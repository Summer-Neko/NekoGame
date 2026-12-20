const { db2 } = require('../../../app/database');
const db = db2;
const {getGenshinWishUrl} = require("./getGenshinUrl");
const {syncPools} = require("./fetchGacha");

// 定义祈愿类型映射
const GACHA_TYPE_MAP = {
    "100": "新手祈愿",
    "200": "常驻祈愿",
    "301": "角色活动祈愿",
    "302": "武器活动祈愿",
    "400": "角色活动祈愿",
    "500": "集录祈愿",
};


async function fetchGenshinGachaData(report) {
    // 获取抽卡记录链接
    const result = await getGenshinWishUrl();
    if (!result.success) {
        console.error(result.message);
        return {success: result.success, message:result.message};
    }

    const gachaUrl = result.message.split('\n')[1].trim();
    report('已获取抽卡链接，开始同步');
    try {
        return await syncPools(db, 'genshin_gacha', GACHA_TYPE_MAP, gachaUrl, report);
    } catch (error) {
        console.error('获取抽卡数据时出错:', error);
        report(`获取抽卡数据时出错:${error}`);
        return { success: false, message: `获取抽卡数据时出错\n${error}`};
    }
}

module.exports = { fetchGenshinGachaData }
