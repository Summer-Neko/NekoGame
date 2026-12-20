const { get } = require('axios');
const { setTimeout: sleep } = require('node:timers/promises');
const { insertLogs } = require('./insertLogs');

async function fetchGachaRecords(pools, link, report, request = get, delay = sleep) {
    const records = [];
    const failed = [];
    for (const [type, name] of Object.entries(pools)) {
        const url = new URL(link);
        if (['21','22'].includes(type)) url.pathname = '/common/gacha_record/api/getLdGachaLog';
        url.searchParams.set('gacha_type', type);
        url.searchParams.set('size', '20');
        const cursors = new Set(['0']);
        const batch = [];
        let cursor = '0';
        for (let page = 1; ; page++) {
            url.searchParams.set('page', String(page));
            url.searchParams.set('end_id', cursor);
            report('获取' + name + ' 第 ' + page + ' 页…');
            let list;
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const { data } = await request(url.href, {timeout:10000});
                    if (data?.retcode === 0 && Array.isArray(data.data?.list)) {
                        list = data.data.list;
                        break;
                    }
                } catch { /* Never log a request URL containing the player's auth key. */ }
                if (attempt < 2) await delay(300 * (attempt+1));
            }
            if (!list || list.some(log => !log?.id || !log.uid || !log.time)) {
                failed.push(name);
                break;
            }
            if (!list.length) {
                records.push(...batch);
                break;
            }
            cursor = String(list.at(-1).id);
            if (cursors.has(cursor)) {
                failed.push(name);
                break;
            }
            cursors.add(cursor);
            batch.push(...list);
            await delay(300);
        }
    }
    if (!records.length && failed.length) throw Error('卡池读取未完成，请重新打开游戏记录页后重试');
    if (new Set(records.map(row => String(row.uid))).size > 1) throw Error('读取期间账号发生变化，请重新刷新');
    return { records, failed };
}

async function syncPools(db, table, pools, link, report) {
    const {records, failed} = await fetchGachaRecords(pools, link, report);
    const added = insertLogs(db, table, records);
    const message = '查询到 ' + records.length + ' 条，新增 ' + added + ' 条' +
        (failed.length ? '。未同步卡池 ' + [...new Set(failed)].join('、') : '');
    report(message);
    return {success:true, uid:records[0]?.uid, message, partial:failed.length > 0};
}

module.exports = { fetchGachaRecords, syncPools };
