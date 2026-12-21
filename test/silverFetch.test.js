const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchPage } = require('../src/utils/analysisGacha/silverHeSdk');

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
