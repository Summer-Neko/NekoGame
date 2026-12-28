const { ipcMain } = require('electron');
const {fetchZzzGachaData} = require("./gachaAnalysisZzz");
const {db2} = require("../../../app/database");
const { zzzChannelName } = require('./zzzPools');
const { registerGachaRefresh } = require('../gachaRefreshIpc');
const db = db2;

registerGachaRefresh('fetchZzzGachaData', 'gachaZzz', (report, selected) => {
    report('正在读取调频缓存…');
    return fetchZzzGachaData(report, selected);
});

ipcMain.handle('get-last-zzz-uid', async () => {
    try {
        const row = await new Promise((resolve, reject) => {
            db.get(
                'SELECT uid FROM zzz_gacha ORDER BY time DESC, length(id) DESC, id DESC LIMIT 1',
                (err, row) => {
                    if (err) return reject(err);
                    resolve(row);
                }
            );
        });
        return row ? row.uid : null;
    } catch (err) {
        console.error('读取绝区零最近导入的 UID 失败:', err);
        return null;
    }
});


ipcMain.handle('get-zzz-player-uids', async () => {
    try {
        const rows = await new Promise((resolve, reject) => {
            db.all(
                'SELECT DISTINCT uid FROM zzz_gacha',
                (err, rows) => {
                    if (err) return reject(err);
                    resolve(rows);
                }
            );
        });
        return rows.map(row => row.uid);
    } catch (err) {
        console.error('未能从数据库获取用户UID:', err);
        throw err;
    }
});


ipcMain.handle('get-zzz-gacha-records', async (event, uid) => {
    try {
        const rows = await new Promise((resolve, reject) => {
            db.all(
                'SELECT * FROM zzz_gacha WHERE uid = ? ORDER BY time DESC, length(id) DESC, id DESC', [String(uid ?? '')],
                (err, rows) => {
                    if (err) return reject(err);
                    resolve(rows);
                }
            );
        });
        return rows.map(record => ({
            id: record.id,
            uid: record.uid,
            gacha_id: record.gacha_id,
            card_pool_type: zzzChannelName(record.gacha_type),
            item_id: record.item_id,
            count: record.count,
            timestamp: record.time,  // 替换time为timestamp
            name: record.name,
            lang: record.lang,
            item_type: record.item_type,
            quality_level: record.rank_type,  // 替换rank_type为quality_level
        }));
    } catch (err) {
        console.error('从数据库获取绝区零抽卡记录失败:', err);
        throw err;
    }
});
