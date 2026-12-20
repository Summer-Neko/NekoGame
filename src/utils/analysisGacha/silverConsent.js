// 白银之城客户端令牌授权状态的持久化（存放在主数据库 settings 表）。
'use strict';

const CONSENT_KEY = 'silverTokenConsent';
const CONSENT_VALUE = 'accepted';

function queryOne(database, sql, args = []) {
    return new Promise((resolve, reject) => {
        database.get(sql, args, (error, row) => error ? reject(error) : resolve(row));
    });
}

function run(database, sql, args = []) {
    return new Promise((resolve, reject) => {
        database.run(sql, args, error => error ? reject(error) : resolve());
    });
}

async function hasSilverTokenConsent(database) {
    try {
        const row = await queryOne(database, 'SELECT value FROM settings WHERE key = ?', [CONSENT_KEY]);
        return row?.value === CONSENT_VALUE;
    } catch {
        return false;
    }
}

async function grantSilverTokenConsent(database) {
    await run(database,
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [CONSENT_KEY, CONSENT_VALUE]);
    return true;
}

async function revokeSilverTokenConsent(database) {
    await run(database, 'DELETE FROM settings WHERE key = ?', [CONSENT_KEY]);
    return true;
}

module.exports = { CONSENT_KEY, CONSENT_VALUE, hasSilverTokenConsent, grantSilverTokenConsent, revokeSilverTokenConsent };
