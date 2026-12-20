const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { promisify } = require('node:util');
const { Database } = require('../src/app/sql');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const processes = require('../src/app/runningGames');

test('Windows paths select the right game and inaccessible paths never guess between duplicates', () => {
    const games = [
        { id: 1, path: 'D:/test/Game.exe' },
        { id: 2, path: 'E:/test/Game.exe' },
        { id: 3, path: 'C:/测试/Game2.exe' }
    ];
    assert.deepEqual([...processes.matchProcesses(games, [
        { name: 'game.exe', file: 'e:\\TEST\\Game.exe' },
        { name: 'GAME.exe', file: null },
        { name: 'game2.EXE' }
    ])], [2, 3]);
    assert.equal(processes.matchProcesses(games, [{ name: 'Game.exe', file: 'C:/test/game.exe' }]).size, 0);
});

test('launch, timeout, duplicate, midnight, sleep and quit use independent session rows', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neko-tracker-'));
    const db = new Database(path.join(dir, 'tracking.sqlite'));
    const exec = db.exec.bind(db);
    const rows = promisify(db.all.bind(db));
    const app = new EventEmitter();
    const ipcMain = new EventEmitter();
    const powerMonitor = new EventEmitter();
    let launches = 0;
    const shell = { openPath: async () => { launches++; return ''; } };
    const mocks = {
        electron: { ipcMain, powerMonitor, shell, app, BrowserWindow: { getAllWindows: () => [] } },
        '../src/app/database': { db }
    };
    for (const [name, exports] of Object.entries(mocks)) {
        const id = require.resolve(name);
        const prior = require.cache[id];
        require.cache[id] = { id, loaded: true, exports };
        t.after(() => { if (prior) require.cache[id] = prior; else delete require.cache[id]; });
    }
    const dayjs = require('dayjs');
    dayjs.extend(require('dayjs/plugin/utc'));
    dayjs.extend(require('dayjs/plugin/timezone'));
    let now = Date.parse('2026-12-01T23:58:30+08:00');
    let active = false;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(processes, 'runningIds', async () => new Set(active ? [1] : []));
    await exec("CREATE TABLE games (id INTEGER PRIMARY KEY, path TEXT, total_time INTEGER);" +
        "INSERT INTO games VALUES(1,'C:/test.exe',0);" +
        "CREATE TABLE game_sessions (id INTEGER PRIMARY KEY, game_id INTEGER, start_time TEXT, end_time TEXT, duration INTEGER);" +
        "CREATE TABLE analysis_cache (id INTEGER);");
    const tracker = require('../src/app/gameTracker');
    const status = async trigger => {
        const next = once(ipcMain, 'running-status-updated');
        trigger();
        return (await next)[1][0];
    };
    t.after(async () => {
        await status(() => powerMonitor.emit('suspend'));
        db.close();
        fs.unlinkSync(path.join(dir, 'tracking.sqlite'));
        fs.rmdirSync(dir);
    });
    await status(tracker.startGameTracking);
    const pending = await status(() => tracker.launch(1));
    assert(pending.starting);
    assert.equal(await tracker.launch(1), false);
    assert.equal(launches, 1);
    now += 61000;
    assert((await status(tracker.initializeTrackedGames)).timedOut);
    assert.equal((await rows('SELECT * FROM game_sessions')).length, 0);
    active = true;
    const started = await status(tracker.initializeTrackedGames);
    assert(started.isRunning);
    now += 16000;
    await status(tracker.initializeTrackedGames);
    now += 17000;
    assert.equal((await status(tracker.initializeTrackedGames)).since, started.since);
    now += 2000;
    await status(() => powerMonitor.emit('suspend'));
    now += 120000;
    await status(() => powerMonitor.emit('resume'));
    now += 5000;
    active = false;
    assert.equal((await status(tracker.initializeTrackedGames)).isRunning, false);
    active = true;
    await status(tracker.initializeTrackedGames);
    now += 3000;
    const quit = once(app, 'quit');
    app.quit = () => app.emit('quit');
    app.emit('before-quit', { preventDefault() {} });
    await quit;
    assert.deepEqual((await rows('SELECT duration FROM game_sessions ORDER BY id')).map(r => r.duration), [29, 6, 5, 3]);
    assert.equal((await rows('SELECT total_time FROM games'))[0].total_time, 43);
});
