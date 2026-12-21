const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { download, fetchIndex, games, findCharacter, framing } = require('./artSources');
const { plan, resource, extract, fetchPack } = require('./artPacks');
const day = 86400000;

// Older remote indexes contain avatar crops only. Keep bundled portrait framing until
// the first portrait-aware index, then respect edits and resets from the editor.
function mergeFocus(previous, incoming) {
    if (!incoming) return previous;
    if (Object.keys(incoming).some(key => key.startsWith('p_'))) return incoming;
    const portraits = Object.entries(previous || {}).filter(([key]) => key.startsWith('p_'));
    return { ...incoming, ...Object.fromEntries(portraits) };
}

function validImage(bytes, url) {
    if (url.endsWith('.png')) return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
}

async function save(file, bytes) {
    const tmp = file + '.' + require('node:crypto').randomUUID() + '.tmp';
    try {
        await fs.writeFile(tmp, bytes);
        await fs.rename(tmp, file);
    } finally {
        await fs.rm(tmp, { force: true }).catch(() => {});
    }
}

function createArtCache(directory, request = download, now = Date.now) {
    const gameDirectory = game => path.join(directory, game);
    let layoutReady = null;
    async function migrateLegacy() {
        await fs.mkdir(directory, { recursive: true });
        const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
            if (!entry.isFile()) continue;
            const lower = entry.name.toLowerCase();
            const owner = games.find(game => lower === (game + '.json').toLowerCase()
                || lower.startsWith(game.toLowerCase() + '-'));
            if (!owner) continue;
            const targetDirectory = gameDirectory(owner);
            const source = path.join(directory, entry.name);
            const target = path.join(targetDirectory, entry.name);
            try {
                await fs.mkdir(targetDirectory, { recursive: true });
                const exists = await fs.stat(target).then(() => true, () => false);
                if (!exists) await fs.rename(source, target);
                else await fs.unlink(source);
            } catch (error) {
                console.warn('迁移旧美术缓存失败:', entry.name, error.message);
            }
        }
    }
    function ensureLayout() {
        if (!layoutReady) layoutReady = migrateLegacy().catch(error => {
            layoutReady = null;
            throw error;
        });
        return layoutReady;
    }

    const jobs = new Map();
    const indices = new Map();
    const pending = new Map();
    const retry = new Map();
    const waiting = [];
    let active = 0;

    function shared(key, task) {
        if (!pending.has(key)) pending.set(key, task().finally(() => pending.delete(key)));
        return pending.get(key);
    }

    async function limited(...args) {
        if (active >= 4) await new Promise(resolve => waiting.push(resolve));
        else active++;
        try {
            return await request(...args);
        } finally {
            if (waiting.length) waiting.shift()();
            else active--;
        }
    }

    async function localIndex(game) {
        await ensureLayout();
        const directoryForGame = gameDirectory(game);
        const file = path.join(directoryForGame, game + '.json');
        if (!indices.has(game)) await shared(file, async () => {
            await fs.mkdir(directoryForGame, { recursive: true });
            const data = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
            const seed = require('./catalog/' + game + '.json');
            indices.set(game, data?.schema === 3 && data.items ? { ...seed, ...data,
                bangboos: { ...seed.bangboos, ...data.bangboos },
                labels: { ...seed.labels, ...data.labels }, focus: mergeFocus(seed.focus, data.focus) }
                : { ...seed, items: { ...data?.items, ...seed.items }, time: 0 });
        });
        return indices.get(game);
    }

    async function lookup(game, name, force = false) {
        const { time, items } = await localIndex(game);
        const file = path.join(gameDirectory(game), game + '.json');
        const resolve = data => {
            const character = findCharacter(data, name);
            if (character) return character;
            if (game === 'zzz') {
                const bangboo = findCharacter({ items: data.bangboos || {} }, name);
                if (bangboo) return 'b_' + bangboo;
            }
            const weapon = findCharacter({ items: data.weapons || {} }, name);
            return weapon ? 'w_' + weapon : null;
        };
        const id = resolve(indices.get(game));
        if (!force && ((time && now() - time < day) || now() < retry.get(game))) return id;
        const refresh = shared(game, async () => {
            try {
                const updated = await fetchIndex(game, limited);
                if (Object.keys(updated.items).length < Object.keys(items).length * .7) throw Error('索引不完整');
                const previous = indices.get(game);
                const data = { ...previous, ...updated, schema: 3, time: now(), items: { ...items, ...updated.items },
                    focus: mergeFocus(previous.focus, updated.focus),
                    bangboos: { ...previous.bangboos, ...updated.bangboos },
                    labels: { ...previous.labels, ...updated.labels },
                    weapons: { ...previous.weapons, ...updated.weapons } };
                await save(file, JSON.stringify(data));
                retry.delete(game);
                indices.set(game, data);
            } catch {
                retry.set(game, now() + 600000);
            }
        });
        if (id) return id; // Never block cached art on a network refresh.
        await refresh;
        return resolve(indices.get(game));
    }

    async function localImage(game, id, kind, pile, repair = false, progress) {
        const item = resource(game,id,kind,pile);
        if (!item) return null;
        await ensureLayout();
        const {url, name} = item;
        const file = path.join(gameDirectory(game), name);
        const local = pathToFileURL(file).href;
        return shared(url, async () => {
            if (!repair && (await fs.stat(file).catch(() => null))?.size) {
                return local;
            }
            if (now() < retry.get(url)) return null;
            try {
                const bytes = await limited(url, 6 * 1024 * 1024, progress);
                if (!validImage(bytes, url)) throw Error('图片格式不符');
                await save(file, bytes);
                return local;
            } catch {
                retry.set(url, now() + 30000);
                return null;
            }
        });
    }

    async function resolveArt(game, name, kind) {
        if (!games.includes(game) || !['avatar', 'banner', 'portrait'].includes(kind)
            || typeof name !== 'string' || !name.trim() || name.length > 80) return null;
        const id = await lookup(game, name.trim());
        if (!id) return null;
        const data = indices.get(game);
        if (kind !== 'banner') return localImage(game, id, kind, data.portraits?.[id]);
        const weaponArt = id.startsWith('w_') && (game === 'starRail' || game === 'silver');
        if (weaponArt) {
            const url = await localImage(game, id, 'portrait');
            const key = game === 'silver' ? 'p_' + id : id;
            const defaults = game === 'silver' ? [50, 50, 170] : [50, 31, 300];
            if (url) return {url, focus: framing(game, indices.get(game).focus?.[key] || defaults)};
        }
        if (!id.startsWith('w_') && !id.startsWith('b_')) {
            const url = await localImage(game, id, 'portrait', data.portraits?.[id]);
            const key = ['starRail', 'zzz', 'silver'].includes(game) ? 'p_' + id : id;
            if (url) return { url, focus: framing(game, data.focus?.[key], true) };
        }
        const url = await localImage(game, id, 'avatar');
        if (id.startsWith('w_')) return url && { url, fallback: weaponArt, focus: framing(game, data.focus?.[id] || [50, 50, 170]) };
        if (id.startsWith('b_')) return url && {url, focus:[50,50,170]};
        const fallback = game === 'genshin' || game === 'wuWa';
        return url && { url, fallback: true, focus: fallback ? [50, 42, 156] : framing(game, data.focus?.[id]) };
    }

    async function prepare(game, force) {
        if (!games.includes(game)) throw Error('未知游戏');
        await ensureLayout();
        if (force) await lookup(game, '', true);
        return plan(gameDirectory(game), game, await localIndex(game));
    }
    resolveArt.estimate = async game => {
        const { totalBytes, unknown, tasks } = await prepare(game, false);
        return { game, totalBytes, unknown, count: tasks.length };
    };
    resolveArt.update = (game, notify = () => {}) => {
        if (!games.includes(game)) throw Error('未知游戏');
        if (jobs.has(game)) return jobs.get(game);
        const job = (async () => {
            const {tasks, archive, totalBytes, unknown} = await prepare(game, true);
            const state = { game, completed: 0, failed: 0, total: tasks.length, offline: retry.has(game),
                loaded: 0, totalBytes, unknown, phase: archive ? '下载资源包' : '增量更新' };
            let last = 0;
            const report = (immediate = false) => {
                if (!immediate && Date.now() - last < 100) return;
                last = Date.now();
                notify({ ...state, files: tasks.map(task => [task.label, task.status || task.progress || '等待中', task.size || 0]) });
            };
            report(true);
            if (archive) {
                try {
                    await extract(game, archive, tasks, request === download ? fetchPack : limited, bytes => {
                        state.loaded = bytes;
                        report();
                    }, async (task, bytes) => {
                        state.phase = '校验并解压';
                        state.loaded = archive.bytes;
                        const file = path.join(gameDirectory(game), task.name);
                        if (!validImage(bytes, task.url)) throw Error('图片格式错误');
                        await save(file, bytes);
                        retry.delete(task.url);
                        task.status = '已完成';
                        state.completed++;
                        report();
                    });
                } catch {
                    for (const task of tasks) delete task.progress;
                    state.phase = '切换至原图源';
                    state.totalBytes = tasks.reduce((sum, task) => sum + (!task.status && task.size || 0), 0);
                    state.loaded = 0;
                    report(true);
                }
            }
            const pending = tasks.filter(task => !task.status);
            if (pending.length && archive && state.phase === '校验并解压') state.phase = '补齐新增素材';
            async function worker() {
                while (pending.length) {
                    const item = pending.shift();
                    item.status = '下载中';
                    report();
                    retry.delete(item.url);
                    const local = await localImage(game, item.id, item.kind, item.pile, item.repair, (received, size) => {
                        if (size) item.status = Math.min(99, Math.floor(received / size * 100)) + '%';
                        report();
                    });
                    if (local) {
                        item.status = '已完成';
                        state.loaded += item.size || 0;
                    } else {
                        item.status = '未完成';
                        state.failed++;
                    }
                    state.completed++;
                    report();
                }
            }
            await Promise.all([worker(), worker()]);
            state.phase = state.failed ? '部分未完成' : state.total ? '已完成' : '已是最新';
            report(true);
            return state;
        })().finally(() => jobs.delete(game));
        jobs.set(game, job);
        return job;
    };

    resolveArt.directory = game => {
        if (!games.includes(game)) throw Error('未知游戏');
        return gameDirectory(game);
    };
    resolveArt.ensureLayout = ensureLayout;
    return resolveArt;
}

module.exports = { createArtCache };
