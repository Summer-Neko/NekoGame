const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../src/app/sql');
const { wipeSession } = require('../src/utils/analysisGacha/silverHeSdk');
const {
    CONSENT_KEY, hasSilverTokenConsent, grantSilverTokenConsent, revokeSilverTokenConsent
} = require('../src/utils/analysisGacha/silverConsent');

test('wipes token buffers and removes session references', () => {
    const channelToken = Buffer.from('client-token-secret');
    const heiToken = Buffer.from('hei-token-secret');
    const session = { roleId: '123', channelToken, heiToken };
    wipeSession(session);
    assert.equal(session.channelToken, null);
    assert.equal(session.heiToken, null);
    assert.ok(channelToken.every(byte => byte === 0));
    assert.ok(heiToken.every(byte => byte === 0));
    assert.equal(session.roleId, '123');
    assert.doesNotThrow(() => wipeSession(null));
});

test('token consent is stored only after acceptance and can be revoked', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-consent-'));
    const db = new Database(path.join(root, 'neko_game.db'));
    t.after(() => db.close());
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await new Promise((resolve, reject) => db.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)',
        error => error ? reject(error) : resolve()));
    const run = (sql, args = []) => new Promise((resolve, reject) => db.run(sql, args, error => error ? reject(error) : resolve()));
    assert.equal(await hasSilverTokenConsent(db), false);
    await grantSilverTokenConsent(db);
    assert.equal(await hasSilverTokenConsent(db), true);
    const row = await new Promise((resolve, reject) => db.get('SELECT value FROM settings WHERE key = ?', [CONSENT_KEY],
        (error, value) => error ? reject(error) : resolve(value)));
    assert.deepEqual(row, { value: 'accepted' });
    await revokeSilverTokenConsent(db);
    assert.equal(await hasSilverTokenConsent(db), false);
    // 重复同意不报错，仍然保持已同意状态。
    await grantSilverTokenConsent(db);
    await grantSilverTokenConsent(db);
    assert.equal(await hasSilverTokenConsent(db), true);
    // 写库失败时按未同意处理。
    const broken = { get: (_sql, _args, callback) => callback(new Error('closed')), run: () => {} };
    assert.equal(await hasSilverTokenConsent(broken), false);
});
