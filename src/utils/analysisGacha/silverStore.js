// silver_gacha 表结构与持久化（接收 better-sqlite3 的 Database 实例，便于独立测试）。
'use strict';

const { isValidStoredUid } = require('./silverIdentity');

const SILVER_SCHEMA_SQL = 'CREATE TABLE IF NOT EXISTS silver_gacha (' +
    'uid TEXT NOT NULL, id TEXT NOT NULL, time TEXT NOT NULL, position INTEGER NOT NULL, ' +
    'record TEXT NOT NULL, PRIMARY KEY (uid, id))';

function all(database, sql, args = []) {
    return new Promise((resolve, reject) => {
        database.all(sql, args, (error, rows) => error ? reject(error) : resolve(rows));
    });
}

function assertUid(uid) {
    if (!isValidStoredUid(uid)) throw new Error('请检查角色 UID。');
}

/**
 * 把一整份快照原子写入：已存在的同 id 记录更新顺序/内容，新增记录插入；绝不删除旧记录。
 * @returns {Promise<{inserted:number,total:number,read:number}>}
 */
async function saveRecords(database, uid, records) {
    assertUid(uid);
    if (!Array.isArray(records) || records.some(row => !row?.id || !row.timestamp ||
        !Number.isSafeInteger(row.position) || row.position < 0 || (row.uid != null && String(row.uid) !== String(uid)))) {
        throw Error('破幕数据无效或账号不一致');
    }
    if (new Set(records.map(row => row.id)).size !== records.length) throw Error('破幕快照包含重复的记录编号');
    return database.transaction(() => {
        const count = database.prepare('SELECT COUNT(*) AS count FROM silver_gacha WHERE uid = ?');
        const before = count.get(uid).count;
        if (!records.length) return { inserted: 0, total: before, read: 0 };
        database.prepare(`INSERT INTO silver_gacha(uid, id, time, position, record)
            SELECT ?, json_extract(value, '$.id'), json_extract(value, '$.timestamp'),
                json_extract(value, '$.position'), value FROM json_each(?) WHERE true
            ON CONFLICT(uid, id) DO UPDATE SET time = excluded.time,
                position = excluded.position, record = excluded.record`).run(uid, JSON.stringify(records));
        const total = count.get(uid).count;
        return { inserted: total - before, total, read: records.length };
    }).immediate();
}

/** 读取某 UID 全部记录（新 -> 旧，同秒按官方顺序）并把数据库中的 position 合并进记录。 */
async function loadRecords(database, uid) {
    const rows = await all(database,
        'SELECT record, position FROM silver_gacha WHERE uid = ? ORDER BY time DESC, position ASC, rowid ASC', [uid]);
    return rows.map(row => {
        const record = JSON.parse(row.record);
        return { ...record, position: row.position };
    });
}

async function getUids(database) {
    const rows = await all(database, 'SELECT uid FROM silver_gacha GROUP BY uid ORDER BY MAX(rowid) DESC');
    return rows.map(row => row.uid);
}

module.exports = { SILVER_SCHEMA_SQL, saveRecords, loadRecords, getUids, assertUid };
