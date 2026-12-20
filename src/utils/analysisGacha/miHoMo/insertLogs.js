const tables = new Set(['genshin_gacha', 'zzz_gacha', 'starRail_gacha', 'miliastra_gacha']);
const columns = 'id,uid,gacha_id,gacha_type,item_id,count,time,name,lang,item_type,rank_type';

// Called inside the schema transaction. Source IDs are opaque decimal strings and
// only identify a draw within an account. Preserve rowids and all historical rows.
function ensureAccountKeys(db) {
    for (const table of tables) {
        const fields = db.pragma('table_info(' + table + ')');
        if (fields.some(f => f.name === 'uid' && f.pk)) continue;
        if (fields.length && (fields.map(f => f.name).join(',') !== columns || fields[0].pk !== 1 ||
            db.get("SELECT 1 FROM sqlite_master WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL", [table]))) {
            // Do not rebuild custom schemas. Their original primary key will still apply.
            continue;
        }
        const temp = fields.length ? table + '_by_account' : table;
        db.exec(`CREATE TABLE ${temp} (
            id TEXT, uid TEXT NOT NULL, gacha_id TEXT${table === 'starRail_gacha' ? ' NOT NULL' : ''},
            gacha_type TEXT NOT NULL, item_id TEXT${table === 'genshin_gacha' ? " DEFAULT ''" : ''},
            count INTEGER, time TEXT NOT NULL, name TEXT, lang TEXT, item_type TEXT,
            rank_type INTEGER, PRIMARY KEY(uid,id)
        );`);
        if (!fields.length) continue;
        db.exec(`INSERT INTO ${temp}(rowid,${columns}) SELECT rowid,${columns} FROM ${table};`);
        if (db.get(`SELECT (SELECT COUNT(*) FROM ${temp}) != (SELECT COUNT(*) FROM ${table}) mismatch`).mismatch)
            throw Error('抽卡记录迁移校验未通过');
        db.exec(`DROP TABLE ${table}; ALTER TABLE ${temp} RENAME TO ${table}`);
    }
}

function insertLogs(db, table, logs) {
    if (!tables.has(table)) throw new Error('未知抽卡表');
    const scoped = db.pragma('table_info(' + table + ')').some(f => f.name === 'uid' && f.pk);
    const dress = table === 'miliastra_gacha';
    const rows = logs.map(log => {
        const type = (dress && log.op_gacha_type) || log.gacha_type;
        const name = (dress && log.item_name) || log.name;
        if (![log.id,log.uid].every(value => (typeof value === 'string' && /^\d+$/.test(value)) ||
            (Number.isSafeInteger(value) && value > 0)) || !type || !log.time || !name) {
            throw Error('抽卡记录缺少有效的编号、账号、卡池、时间或名称，未写入本批数据');
        }
        return [String(log.id), String(log.uid), (dress && log.schedule_id) || log.gacha_id || '',
            String(type), log.item_id || '', log.count ?? 1, log.time, name, log.lang || 'zh-cn',
            log.item_type || '', log.rank_type];
    });
    if (!scoped) {
        const existing = db.prepare('SELECT uid FROM ' + table + ' WHERE id=?');
        for (const [id, uid] of rows) {
            const prior = existing.get(id);
            if (prior && prior.uid !== uid) throw Error('旧版自定义数据表存在跨账号记录冲突，请保留备份并检查表结构');
        }
    }
    return db.batch(`INSERT INTO ${table} (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT DO NOTHING`, rows);
}
module.exports = { insertLogs, ensureAccountKeys };
