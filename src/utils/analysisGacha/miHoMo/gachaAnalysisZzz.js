const { db2: db } = require('../../../app/database');
const { get } = require('axios');
const { setTimeout: delay } = require('node:timers/promises');
const { getZZZUrl } = require('./getZZZUrl');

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

async function requestPage(url) {
    for (let retry = 0; ; retry++) {
        let data;
        try {
            ({ data } = await get(url.href, { timeout: 10000 }));
        } catch {
            throw new Error('无法连接调频记录接口，请检查网络后重试。');
        }
        if (data?.retcode === 0 && Array.isArray(data.data?.list)) return data.data;
        if (Number(data?.retcode) === -110 && retry < 3) {
            await delay(1800 * (retry + 1));
            continue;
        }
        const code = Number(data?.retcode);
        if ([-101, -100, -109].includes(code) || (code === -1 && /auth key.*time out/i.test(data?.message || ""))) {
            throw new Error('调频记录链接已失效，请在游戏内重新打开调频记录页面后重试。');
        }
        const error = new Error(Number.isFinite(code) ? `调频接口返回错误 ${code}。` : '调频接口返回的数据格式有误。');
        error.retcode = code;
        throw error;
    }
}

async function fetchZzzGachaData(event) {
    const sendStatus = message => {
        if (!event.sender.isDestroyed()) event.sender.send('gacha-records-status', message, 'gachaZzz');
    };
    try {
        const result = await getZZZUrl();
        if (!result.success) throw new Error(result.message);

        const records = new Map();
        const seenBaseRecords = new Map();
        const unavailable = [];
        for (const { type, realType, name, params, optional } of result.pools) {
            const url = new URL(result.url);
            const query = url.searchParams;
            query.delete('begin_id');
            query.set('size', '20');
            query.set('gacha_type', type);
            query.set('real_gacha_type', realType);
            for (const [key, value] of Object.entries(params || {})) query.set(key, value);
            let endId = '0';
            const cursors = new Set([endId]);
            const seen = seenBaseRecords.get(realType) || new Set();
            seenBaseRecords.set(realType, seen);
            try {
                for (let page = 1; ; page++) {
                    query.set('page', String(page));
                    query.set('end_id', endId);
                    sendStatus("正在获取" + name + " · 第 " + page + " 页");
                    const { list, list_v2: additional } = await requestPage(url);
                    const pageRecords = [...list, ...(Array.isArray(additional) ? additional : [])];
                    if (!pageRecords.length || (optional && pageRecords.every(record => seen.has(record.id)))) {
                        await delay(350);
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
                    await delay(350);
                }
            } catch (error) {
                if (!optional) throw error;
                unavailable.push(name);
            }
        }

        const inserted = await insertGachaLogs([...records.values()]);
        const message = `查询到 ${records.size} 条调频记录，新增 ${inserted} 条。`;
        const summary = unavailable.length ? message + ' 部分子频段暂未同步：' + unavailable.join('、') : message;
        sendStatus(summary);
        return { success: true, message: summary };
    } catch (error) {
        const message = error.message || '调频记录读取失败，请重试。';
        sendStatus(message);
        return { success: false, message };
    }
}

module.exports = { fetchZzzGachaData };
