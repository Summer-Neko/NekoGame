const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchPage, getPoolToken } = require('../src/utils/analysisGacha/silverHeSdk');

test('Silver Palace rate-limit retries the same page after backoff', async () => {
    const calls = [];
    const busy = {
        status: 429,
        headers: new Headers({ 'retry-after': '0' }),
        text: async () => ''
    };
    const ok = {
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ code: 0, data: { log_data: [], next_cursor: null } })
    };
    const fetchImpl = async (url, options) => {
        const parsed = new URL(url);
        calls.push({
            page: parsed.searchParams.get('page'),
            cursor: parsed.searchParams.get('cursor'),
            authorization: options.headers.Authorization
        });
        return calls.length === 1 ? busy : ok;
    };
    const started = Date.now();
    const result = await fetchPage('test-token', 2, 'cursor-abc', {
        fetchImpl
    });
    assert.ok(Date.now() - started >= 1400, 'busy response should back off before retrying');
    assert.equal(result.code, 0);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].page, '2');
    assert.equal(calls[1].page, '2');
    assert.equal(calls[0].cursor, 'cursor-abc');
    assert.equal(calls[1].cursor, 'cursor-abc');
    assert.equal(calls[1].authorization, 'Bearer test-token');
});

test('a consumed Silver Palace ticket stops immediately and never exposes the response', async t => {
    const request = t.mock.method(globalThis, 'fetch', async () => ({
        headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
        text: async () => JSON.stringify({ desc: 'invalid_ticket', detail: 'private-test-data' })
    }));
    const session = { region: 'global', serverId: '977', userId: '1', roleId: '2', udid: 'fake' };
    await assert.rejects(getPoolToken(session, 'example-ticket', '2001'), error => {
        assert.equal(error.code, 'invalid_ticket');
        assert.equal(error.fatal, true);
        assert.match(error.message, /JSON/);
        assert.doesNotMatch(error.message, /private-test-data|example-ticket/);
        return true;
    });
    assert.equal(request.mock.callCount(), 1);
    assert.equal(new URL(request.mock.calls[0].arguments[0]).hostname, 'pd-release-hmt-gacha.silverpalacegame.com');
});
