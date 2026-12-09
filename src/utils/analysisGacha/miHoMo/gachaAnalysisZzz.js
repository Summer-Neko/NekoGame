const { db2: db } = require('../../../app/database');
const { getZZZUrl } = require('./getZZZUrl');
const { poolUrl, requestPage } = require('./zzzRequests');

async function insertGachaLogs(logs) {
    const statement = db.prepare(`INSERT OR IGNORE INTO zzz_gacha
        (id, uid, gacha_id, gacha_type, item_id, count, time, name, lang, item_type, rank_type)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const writes = logs.map(log => new Promise((resolve, reject) => {
        const { id, uid, gacha_id, gacha_type, item_id, count, time, name, lang, item_type, rank_type } = log;
        statement.run([id, uid, gacha_id, gacha_type, item_id, count, time, name, lang, item_type, rank_type], function (error) {
            if (error) reject(error);
            else resolve(this.changes);
        });
    }));
    statement.finalize();
    return (await Promise.all(writes)).reduce((total, changes) => total + changes, 0);
}

async function fetchZzzGachaData(report) {
    try {
        const result = await getZZZUrl();
        if (!result.success) throw new Error(result.message);

        const records = new Map();
        const seenBaseRecords = new Map();
        const unavailable = [];
        for (const [poolIndex, pool] of result.pools.entries()) {
            const { type, realType, name, optional } = pool;
            const url = poolUrl(result.url, pool);
            const query = url.searchParams;
            let endId = '0';
            const cursors = new Set([endId]);
            const seen = seenBaseRecords.get(realType) || new Set();
            seenBaseRecords.set(realType, seen);
            try {
                for (let page = 1; ; page++) {
                    query.set('page', String(page));
                    query.set('end_id', endId);
                    report("正在获取" + name + " · 第 " + page + " 页");
                    const { list, list_v2: additional } = poolIndex === 0 && page === 1
                        ? result.firstPage : await requestPage(url);
                    const pageRecords = [...list, ...(Array.isArray(additional) ? additional : [])];
                    if (!pageRecords.length || (optional && pageRecords.every(record => seen.has(record.id)))) {
                        break;
                    }
                    for (const record of pageRecords) {
                        if (!record?.id || !record.uid) continue;
                        seen.add(record.id);
                        const group = String(record.gacha_type) === type ? realType : record.gacha_type || realType;
                        records.set(record.id, { ...record, gacha_type: group });
                    }
                    endId = (list.length ? list : pageRecords).at(-1)?.id;
                    if (!endId || cursors.has(endId)) throw new Error(name + '的分页游标无效，请重新刷新。');
                    cursors.add(endId);
                }
            } catch (error) {
                if (!optional) throw error;
                unavailable.push(name);
            }
        }

        const inserted = await insertGachaLogs([...records.values()]);
        const message = `查询到 ${records.size} 条调频记录，新增 ${inserted} 条。`;
        const summary = unavailable.length ? message + ' 部分子频段暂未同步：' + unavailable.join('、') : message;
        report(summary);
        return { success: true, message: summary, uid: records.values().next().value?.uid };
    } catch (error) {
        const message = error.message || '调频记录读取失败，请重试。';
        report(message);
        return { success: false, message };
    }
}

module.exports = { fetchZzzGachaData };
