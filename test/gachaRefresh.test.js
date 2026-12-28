const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const readSource = name => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

function setup(refresh) {
    const handlers = new Map();
    const backend = {
        module: {},
        require: () => ({ ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) } })
    };
    vm.runInNewContext(readSource('utils/analysisGacha/gachaRefreshIpc.js'), backend);
    backend.module.exports.registerGachaRefresh('refresh-zzz', 'gachaZzz', refresh);

    const messages = [];
    const progress = [];
    const errors = [];
    const renderer = vm.createContext({
        window: { electronAPI: { on() {}, invoke: async (channel, ...args) => invoke(channel, ...args) } },
        animationMessage: (...args) => messages.push(args),
        console: { error: (...args) => errors.push(args) }
    });
    const sender = { isDestroyed: () => false, send: (...args) => progress.push(args) };
    const invoke = (channel, ...args) => handlers.get(channel)({ sender }, ...args);
    vm.runInContext(readSource('js/gameTools/gacha.js'), renderer);

    function mount(reload) {
        const controller = new AbortController();
        const button = new EventTarget();
        const attributes = new Map();
        button.textContent = '刷新数据';
        button.setAttribute = (name, value) => attributes.set(name, value);
        button.removeAttribute = name => attributes.delete(name);
        renderer.mountGachaRefresh({ querySelector: () => button }, controller.signal, 'refresh-zzz', reload);
        return {
            button,
            attributes,
            close: () => controller.abort(),
            click: () => button.dispatchEvent(new Event('click'))
        };
    }
    return { mount, invoke, progress, messages, errors };
}

test('returning to a gacha page rejoins the same refresh and reloads the synced account', async () => {
    let finish;
    let calls = 0;
    const { mount, invoke, progress, messages } = setup(report => {
        calls++;
        report('正在获取第 2 页');
        return new Promise(resolve => { finish = resolve; });
    });
    const loaded = [];
    const first = mount(result => loaded.push(['first', result?.uid]));
    await nextTurn();
    first.click();
    first.click();
    await nextTurn();
    assert.equal(first.button.disabled, true);
    first.close();

    const second = mount(result => loaded.push(['second', result?.uid]));
    assert.equal(second.button.disabled, true);
    assert.equal(second.attributes.get('aria-busy'), 'true');
    second.click();
    const duplicate = invoke('refresh-zzz');
    await nextTurn();
    assert.deepEqual(loaded, [['first', undefined], ['second', undefined]]);
    assert.equal(calls, 1);
    assert.deepEqual(progress.at(-1), ['gacha-records-status', '正在获取第 2 页', 'gachaZzz']);
    finish({ success: true, uid: 'second-account', message: '同步完成' });
    await duplicate;
    await nextTurn();
    assert.deepEqual(loaded, [['first', undefined], ['second', undefined], ['second', 'second-account']]);
    assert.equal(second.button.disabled, false);
    assert.equal(second.attributes.has('aria-busy'), false);
    assert.deepEqual(messages, [[true, '同步完成']]);
});

test('refresh can be retried after a failed initial read and a rejected sync', async () => {
    let calls = 0;
    const { mount, invoke, errors } = setup(() => {
        if (++calls === 1) throw new Error('temporary network failure');
        return { success: true };
    });
    let reads = 0;
    const page = mount(() => {
        if (++reads === 1) throw new Error('temporary database failure');
    });
    await nextTurn();
    assert.equal(page.button.disabled, false);
    page.click();
    await nextTurn();
    assert.equal(page.button.disabled, false);
    assert.equal(invoke('wait-for-gacha-refresh', 'refresh-zzz'), null);
    page.click();
    await nextTurn();
    assert.equal(page.button.disabled, false);
    assert.equal(calls, 2);
    assert.equal(reads, 2);
    assert.equal(errors.length, 2);
});

test('the requested server reaches the sync handler and cannot join a different active refresh', async () => {
    let resolve;
    const { invoke } = setup((report, selected) => {
        assert.equal(selected, 'eu');
        return new Promise(done => { resolve = done; });
    });
    const pending = invoke('refresh-zzz', 'eu');
    await nextTurn();
    const conflict = await invoke('refresh-zzz', 'cn');
    assert.equal(conflict.success, false);
    assert.equal(invoke('refresh-zzz', 'eu'), pending);
    resolve({ success: true });
    await pending;
});
