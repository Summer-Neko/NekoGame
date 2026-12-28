const { ipcMain, clipboard } = require('electron');
const { wuwaRegion } = require('./wuwaGachaLog');
const { registerGachaRefresh } = require('./gachaRefreshIpc');
const { db2 } = require('../../app/database'); // 引入数据库实例
const { parseGachaUrl, fetchAllGachaLogs } = require('./gachaUtils'); // 工具方法
const { getGamePath, extractGachaUrl, findLocalWuwaLink, getCloudGachaUrl } = require("./getWutheringWavesPath"); // 获取游戏路径和祈愿链接
const db = db2; // 数据库实例

// 导入其他抽卡分析IPC
require('./miHoMo/genShinIpc');
require('./miHoMo/starRailIpc');
require('./miHoMo/zzzIpc');
require('./silverIpc');
require('./miHoMo/miliastraIpc');
require('./deleteUID');
require('./commonitems');
require('./gachaDelete');


/**
 * 获取上次查询的玩家 UID
 */
ipcMain.handle('get-last-query-uid', async () => {
    try {
        const row = await new Promise((resolve, reject) => {
            db.get(
                'SELECT player_id FROM gacha_logs ORDER BY timestamp DESC LIMIT 1',
                (err, row) => {
                    if (err) return reject(err);
                    resolve(row);
                }
            );
        });
        return row ? row.player_id : null;
    } catch (err) {
        console.error('Error fetching last query UID:', err);
        return null;
    }
});

/**
 * 获取所有玩家 UID
 */
ipcMain.handle('get-player-uids', async () => {
    try {
        const rows = await new Promise((resolve, reject) => {
            db.all(
                'SELECT DISTINCT player_id FROM gacha_logs',
                (err, rows) => {
                    if (err) return reject(err);
                    resolve(rows);
                }
            );
        });
        return rows.map(row => row.player_id);
    } catch (err) {
        console.error('Error fetching player UIDs:', err);
        return [];
    }
});

/**
 * 获取所有祈愿记录
 */
// 获取祈愿记录
ipcMain.handle('get-gacha-records', async (event, uid) => {
    try {
        const rows = await new Promise((resolve, reject) => {
            db.all(
                'SELECT * FROM gacha_logs WHERE player_id = ? ORDER BY timestamp DESC, draw_order ASC, id DESC', [String(uid ?? '')],
                (err, rows) => {
                    if (err) return reject(err);
                    resolve(rows);
                }
            );
        });
        return rows;
    } catch (err) {
        console.error('Error fetching gacha records:', err);
        return [];
    }
});


/**
 * 刷新祈愿记录
 */
registerGachaRefresh('refresh-gacha-records', 'gachaWuwa', async (report, selected) => {
    try {
        report('正在获取抽卡记录...');

        let gachaUrl;
        try {
            report('正在读取本地鸣潮日志并提取抽卡链接...');
            gachaUrl = await findLocalWuwaLink(selected);
        } catch (localError) {
            if (selected !== 'auto' && selected !== 'cn') {
                throw new Error('未找到国际服唤取链接，请在游戏库添加对应客户端并打开唤取记录。');
            }
            const localMessage = localError instanceof Error ? localError.message : String(localError);
            console.warn('[本地日志] 获取抽卡链接失败，尝试云鸣潮兜底:', localMessage);
            report('本地日志读取失败，正在打开云鸣潮获取抽卡链接...');
            try {
                gachaUrl = await getCloudGachaUrl();
            } catch (cloudError) {
                const cloudMessage = cloudError instanceof Error ? cloudError.message : String(cloudError);
                throw new Error('本地日志读取失败：' + localMessage + '；云鸣潮获取失败：' + cloudMessage);
            }
        }

        if (!gachaUrl) throw new Error('未找到祈愿链接');
        const region = wuwaRegion(gachaUrl);
        if (selected !== 'auto' && selected !== region) throw new Error('请在所选区服中打开唤取记录。');
        clipboard.writeText(gachaUrl);
        report('获取到抽卡链接，已复制到剪贴板');

        const params = parseGachaUrl(gachaUrl);
        const { totalRecords, newRecords, failed } = await fetchAllGachaLogs(params, report, region);

        report(`本次共查询到 ${totalRecords} 条记录，新增 ${newRecords} 条记录。抽卡链接已复制到剪贴板`);
        if (totalRecords === 0){
            global.Notify(false, `链接可能已经过期，请尝试重新打开抽卡界面`);
            return { success: false, totalRecords, newRecords };
        }else {
            return { success: true, uid: params.playerId, partial: failed.length > 0, totalRecords, newRecords,
                message: '新增 ' + newRecords + ' 条唤取记录' + (failed.length ? '，未同步卡池 ' + failed.join('、') : '') };
        }
    } catch (err) {
        const errorMessage = (err instanceof Error) ? err.message : String(err);
        console.error("获取记录失败:", errorMessage);
        report(`获取记录失败: ${errorMessage}`);
        global.Notify(false, errorMessage);
        return { success: false, error: errorMessage };
    }
});


// 获取鸣潮路径
ipcMain.handle('get-wuthering-waves-gacha-url', async () => {
    try {
        const gamePath = await getGamePath(); // 调用更新后的函数
        const gachaUrl = await extractGachaUrl(gamePath);
        return { success: true, gachaUrl };
    } catch (err) {
        console.error("获取祈愿链接失败:", err.message);
        return { success: false, error: err.message };
    }
});
