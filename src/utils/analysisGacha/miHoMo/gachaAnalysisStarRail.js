const { db2 } = require('../../../app/database');
const db = db2;
const { getStarRailLink } = require('./getStarRailUrl');
const {syncPools} = require("./fetchGacha");

// 定义祈愿类型映射
const GACHA_TYPE_MAP = {
    '1': '常驻跃迁',
    '2': '新手跃迁',
    '11': '角色活动跃迁',
    '12': '光锥活动跃迁',
    '21': '角色联动跃迁',
    '22': '光锥联动跃迁'
};



async function fetchStarRailGachaData(report) {
    // 获取抽卡记录链接
    const result = getStarRailLink();
    if (!result.success) {
        console.error(result.message);
        return {success: result.success, message:result.message};
    }

    const gachaUrl = result.message.split('\n')[1].trim();
    report('已获取抽卡链接，开始同步');
    try {
        return await syncPools(db, 'starRail_gacha', GACHA_TYPE_MAP, gachaUrl, report);
    } catch (error) {
        console.error('获取抽卡数据时出错:', error);
        report(`获取抽卡数据时出错:${error}`);
        return { success: false, message: `获取抽卡数据时出错\n${error}`};
    }
}

module.exports = { fetchStarRailGachaData }
