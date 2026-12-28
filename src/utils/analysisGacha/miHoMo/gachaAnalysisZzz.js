const { db2: db } = require('../../../app/database');
const { getZZZUrl } = require('./getZZZUrl');
const { poolUrl, requestPage } = require('./zzzRequests');

const { insertLogs } = require('./insertLogs');

async function fetchZzzGachaData(report, selected) {
    try {
        const result = await getZZZUrl(selected);
        if (!result.success) throw new Error(result.message);

        const records = new Map();
        const unavailable = [];
        const channelPages = new Map();
        for (const [poolIndex, pool] of result.pools.entries()) {
            const { type, realType, name, optional } = pool;
            const url = poolUrl(result.url, pool);
            const query = url.searchParams;
            let endId = '0';
            const cursors = new Set([endId]);
            const batch = new Map();
            try {
                for (let page = 1; ; page++) {
                    query.set('page', String(page));
                    query.set('end_id', endId);
                    const progress = (channelPages.get(realType) || 0) + 1;
                    channelPages.set(realType, progress);
                    report(`正在获取${name} · 第 ${progress} 页\n同步可能耗时较长，请耐心等待。`);
                    const { list, list_v2: additional } = poolIndex === 0 && page === 1
                        ? result.firstPage : await requestPage(url);
                    const pageRecords = [...list, ...(Array.isArray(additional) ? additional : [])];
                    if (!pageRecords.length) {
                        break;
                    }
                    for (const record of pageRecords) {
                        if (!record?.id || !record.uid) throw Error('调频记录缺少编号或账号');
                        const group = String(record.gacha_type) === type ? realType : record.gacha_type || realType;
                        batch.set(String(record.uid) + '/' + record.id, { ...record, gacha_type: group });
                    }
                    endId = (list.length ? list : pageRecords).at(-1)?.id;
                    if (!endId || cursors.has(endId)) throw new Error(name + '的分页游标无效，请重新刷新。');
                    cursors.add(endId);
                }
                for (const [id, record] of batch) {
                    if (!records.has(id)) records.set(id, record);
                }
            } catch (error) {
                if (!optional) throw error;
                unavailable.push(name);
            }
        }

        if (new Set([...records.values()].map(row => String(row.uid))).size > 1) throw Error('读取期间账号发生变化，请重新刷新');
        const inserted = insertLogs(db, 'zzz_gacha', [...records.values()]);
        const message = `查询到 ${records.size} 条调频记录，新增 ${inserted} 条。`;
        const summary = unavailable.length ? message + ' 以下频段有部分记录暂未同步：' + [...new Set(unavailable)].join('、') : message;
        report(summary);
        return { success: true, partial: unavailable.length > 0, message: summary, uid: records.values().next().value?.uid };
    } catch (error) {
        const message = error.message || '调频记录读取失败，请重试。';
        report(message);
        return { success: false, message };
    }
}

module.exports = { fetchZzzGachaData };
