const { ipcMain, app, powerMonitor, shell } = require('electron');
const { db } = require('./database');
const { changeSessions, updateTotal, notifySessionsChanged } = require('./pagesIpc/sessionChanges');
const { runningIds, stopReader } = require('./runningGames');
const dayjs = require('dayjs');

const tracked = new Map();
let timer;
let paused = false;
let started = false;
let busy = Promise.resolve();
let reload = true;
const launchTimeout = 60000;
const saveInterval = 15000;
const activePoll = 1000;
const idlePoll = 4000;
const stamp = ms => dayjs(ms).tz('Asia/Shanghai').format('YYYY-MM-DD HH:mm:ss');

function sendRunningStatus() {
    const rows = Array.from(tracked.values(), game => ({
        id: game.id, isRunning: !!game.session, starting: !!game.deadline,
        since: game.session?.since, saved: game.session?.saved, timedOut: !!game.timedOut
    }));
    ipcMain.emit('running-status-updated', null, rows);
    for (const game of tracked.values()) game.timedOut = false;
}

async function begin(game, now, since = now) {
    const time = stamp(now);
    const id = await changeSessions(({ run, get }) => {
        const inserted = run(`INSERT INTO game_sessions(game_id, start_time, end_time, duration)
            SELECT id, ?, ?, 0 FROM games WHERE id = ?`, [time, time, game.id]);
        if (inserted) return (get('SELECT last_insert_rowid() AS id')).id;
    });
    if (id) game.session = { id, since, saved: now };
    game.deadline = 0;
}

async function checkpoint(game, now, close) {
    const session = game.session;
    const end = stamp(Math.max(now, session.saved));
    const updated = await changeSessions(({ run }) => {
        const count = run(`UPDATE game_sessions SET end_time = ?,
            duration = MAX(0, strftime('%s', ?) - strftime('%s', start_time))
            WHERE id = ? AND game_id = ?`, [end, end, session.id, game.id]);
        if (count) {
            run(updateTotal + ' WHERE id = ?', [game.id]);
            run('DELETE FROM analysis_cache');
        }
        return count;
    });
    if (close || !updated) game.session = null;
    else session.saved = now;
}

async function syncGames() {
    reload = false;
    const games = await new Promise((resolve, reject) => {
        db.all("SELECT id, path FROM games WHERE path <> ''", (err, rows) => err ? reject(err) : resolve(rows));
    });
    for (const [id, game] of tracked) {
        if (games.some(row => row.id === id && row.path === game.path)) continue;
        if (game.session) await checkpoint(game, Date.now(), true);
        tracked.delete(id);
    }
    for (const row of games) if (!tracked.has(row.id)) tracked.set(row.id, row);
}

function serialize(work) {
    const task = busy.then(work);
    busy = task.catch(error => console.error('游戏状态更新失败', error.message));
    return task;
}

function schedule(ms) {
    clearTimeout(timer);
    if (!paused && started) timer = setTimeout(() => serialize(scan).catch(() => {}), ms);
}

async function scan() {
    if (paused) return;
    let changed = reload;
    let ended = false;
    try {
        if (reload) await syncGames();
        const running = await runningIds([...tracked.values()]);
        if (paused) return;
        const now = Date.now();
        for (const game of tracked.values()) {
            const active = running.has(game.id);
            if (game.session) {
                const rollover = stamp(game.session.saved).slice(0, 10) !== stamp(now).slice(0, 10);
                if (rollover) {
                    const midnight = dayjs(now).tz('Asia/Shanghai').startOf('day').valueOf();
                    const since = game.session.since;
                    await checkpoint(game, midnight, true);
                    if (active) await begin(game, midnight, since);
                }
                if (game.session && (!active || now - game.session.saved >= saveInterval)) {
                    await checkpoint(game, now, !active);
                } else if (!rollover) continue;
                ended ||= !active;
            } else if (active) {
                await begin(game, now);
            } else if (game.deadline && now >= game.deadline) {
                game.deadline = 0;
                game.timedOut = true;
            } else continue;
            changed = true;
        }
        if (ended) notifySessionsChanged();
    } catch (error) {
        reload = true;
        for (const game of tracked.values()) {
            if (game.deadline && game.deadline <= Date.now()) {
                game.deadline = 0;
                game.timedOut = true;
                changed = true;
            }
        }
        console.error('游戏检测失败', error.message);
    } finally {
        if (changed) sendRunningStatus();
        const games = [...tracked.values()];
        schedule(games.some(g => g.deadline || g.session) ? activePoll : idlePoll);
    }
}

function initializeTrackedGames() {
    reload = true;
    schedule(0);
}

function launch(id) {
    return serialize(async () => {
        if (reload || !tracked.has(id)) await syncGames();
        const game = tracked.get(id);
        if (!game || !/\.exe$/i.test(game.path)) throw new Error('请选择有效的游戏可执行文件');
        if (game.session || game.deadline) {
            sendRunningStatus();
            return false;
        }
        game.deadline = Date.now() + launchTimeout;
        sendRunningStatus();
        try {
            if ((await runningIds([...tracked.values()])).has(id)) return false;
            const error = await shell.openPath(game.path);
            if (error) throw new Error('游戏启动失败');
            return true;
        } catch (error) {
            game.deadline = 0;
            sendRunningStatus();
            throw error;
        } finally {
            schedule(0);
        }
    });
}

function finishAll() {
    paused = true;
    clearTimeout(timer);
    const now = Date.now();
    return serialize(async () => {
        stopReader();
        for (const game of tracked.values()) {
            if (game.session) await checkpoint(game, now, true);
            game.deadline = 0;
        }
        sendRunningStatus();
    });
}

function startGameTracking() {
    if (started) return;
    started = true;
    initializeTrackedGames();
    powerMonitor.on('suspend', () => finishAll().catch(() => {}));
    powerMonitor.on('resume', () => {
        paused = false;
        initializeTrackedGames();
    });
    app.once('before-quit', event => {
        if (![...tracked.values()].some(g => g.session)) return;
        event.preventDefault();
        finishAll().then(() => app.quit(), () => app.quit());
    });
    app.once('will-quit', stopReader);
}

const activeSessionIds = () => [...tracked.values()].filter(game => game.session).map(game => game.session.id);
module.exports = { startGameTracking, initializeTrackedGames, sendRunningStatus, launch,
    activeSessionIds, isActiveSession: id => activeSessionIds().includes(id) };
