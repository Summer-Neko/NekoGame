const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appDir = path.join(__dirname, '../src/app');
const source = fs.readFileSync(path.join(appDir, 'update.js'), 'utf8')
    .replace("import('electron-store')", 'Promise.resolve({ default: Store })');
const flush = () => new Promise(resolve => setImmediate(resolve));

async function start(results, { packaged = true } = {}) {
    const autoUpdater = new EventEmitter();
    const handlers = new Map();
    const phases = [];
    const timers = new Set();
    let calls = 0;
    autoUpdater.checkForUpdates = async () => {
        const result = results[calls++];
        if (result === 'offline') {
            const error = Error('offline');
            autoUpdater.emit('error', error);
            throw error;
        }
        if (result === 'current') autoUpdater.emit('update-not-available');
        if (result === 'available') autoUpdater.emit('update-available', { version: '2.0.0', releaseNotes: '新版' });
        return result;
    };
    const electron = {
        app: { isPackaged: packaged, getVersion: () => '1.0.0' },
        ipcMain: { handle: (key, handler) => handlers.set(key, handler) }
    };
    const context = {
        module: {}, __dirname: appDir,
        Store: class { get() {} },
        console: { error() {} },
        require(name) {
            if (name === 'electron') return electron;
            if (name === 'electron-updater') return { autoUpdater };
            if (name === './releaseNotes') return { renderReleaseChanges: s => s, renderReleaseNotes: s => s };
            return require(name);
        },
        setTimeout(fn, ms) {
            const timer = { fn, ms };
            timers.add(timer);
            return timer;
        },
        clearTimeout: timer => timers.delete(timer)
    };
    vm.runInNewContext(source, context);
    const initialize = context.module.exports.initializeUpdater;
    const launch = initialize({
        getWindow: () => ({ isDestroyed: () => false, webContents: { send: (_, state) => phases.push(state.phase) } }),
        getTray: () => null
    });
    await launch();
    await flush();
    return {
        phases, timers, calls: () => calls,
        manual: () => handlers.get('app-update-action')(null, 'check'),
        async advance(ms) {
            assert.equal(timers.size, 1);
            const [timer] = timers;
            assert.equal(timer.ms, ms);
            timers.delete(timer);
            timer.fn();
            await flush();
        }
    };
}

test('startup checks retry three times and surface only the final failure after three minutes', async () => {
    const update = await start(['offline', null, 'offline', 'offline', 'offline']);
    for (const ms of [10_000, 10_000, 10_000, 180_000]) {
        assert.equal(update.phases.at(-1), 'retrying');
        assert.ok(!update.phases.includes('error'));
        await update.advance(ms);
    }
    assert.equal(update.calls(), 5);
    assert.equal(update.phases.at(-1), 'error');
    assert.equal(update.timers.size, 0);
});

test('a successful retry stops the schedule and preserves an update offer', async () => {
    const update = await start(['offline', 'available']);
    await update.advance(10_000);
    assert.deepEqual(update.phases, ['checking', 'retrying', 'checking', 'available']);
    assert.equal(update.timers.size, 0);
});

test('manual checks take over during the long wait and report their own result immediately', async () => {
    for (const result of ['current', 'offline']) {
        const update = await start(['offline', 'offline', 'offline', 'offline', result]);
        for (let i = 0; i < 3; i++) await update.advance(10_000);
        const state = await update.manual();
        assert.equal(state.phase, result === 'current' ? 'current' : 'error');
        assert.equal(update.timers.size, 0);
    }
});

test('development startup performs no update checks or retries', async () => {
    const update = await start([], { packaged: false });
    assert.equal(update.calls(), 0);
    assert.equal(update.timers.size, 0);
});
