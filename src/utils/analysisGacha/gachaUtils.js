const axios = require('axios'); // 使用 axios 代替 fetch
const { db2 } = require('../../app/database'); // 引入数据库
const db = db2;  // 数据库实例
// 祈愿类型映射
const GACHA_TYPE_MAP = {
    1: "角色活动唤取",
    2: "武器活动唤取",
    3: "角色常驻唤取",
    4: "武器常驻唤取",
    5: "新手唤取",
    6: "新手自选唤取",
    7: "感恩定向唤取",
    8: "角色新旅唤取",
    9: "武器新旅唤取",
    10: "角色联动唤取",
    11: "武器联动唤取",
};

const BASE_URL = {
    cn: 'https://gmserver-api.aki-game2.com/gacha/record/query',
    global: 'https://gmserver-api.aki-game2.net/gacha/record/query'
};
const HEADERS = {
    "User-Agent": "Mozilla/5.0",
    "Content-Type": "application/json",
};

const { saveWuwaPool } = require('./wuwaStore');

async function fetchAllGachaLogs(params, report, region = 'cn') {
    if (!/^\d+$/.test(params.playerId)) throw Error('唤取链接缺少有效玩家 ID');
    let totalRecords = 0, newRecords = 0;
    const failed = [];
    for (const [id, name] of Object.entries(GACHA_TYPE_MAP)) {
        report('正在查询卡池 ' + name);
        try {
            const logs = await fetchPool({ ...params, cardPoolType: Number(id) }, region);
            const added = saveWuwaPool(db, params.playerId, name, logs);
            totalRecords += logs.length;
            newRecords += added;
            report(name + ' 新增 ' + added + ' 条');
        } catch (err) {
            failed.push(name);
            report(name + ' 未同步，' + err.message);
        }
    }
    if (failed.length === Object.keys(GACHA_TYPE_MAP).length) throw Error('所有卡池同步失败，请检查链接或网络后重试');
    return { totalRecords, newRecords, failed };
}

async function fetchPool(params, region) {
    for (let attempt = 0; ; attempt++) {
        try {
            const { data } = await axios.post(BASE_URL[region], params, { headers: HEADERS, timeout: 10000 });
            if (!Array.isArray(data?.data) || (data.code != null && ![0,200].includes(Number(data.code)))) {
                throw Error('接口没有返回有效记录');
            }
            return data.data;
        } catch (err) {
            if (err.response?.status !== 502 || attempt >= 2) throw err;
            await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
        }
    }
}

/**
 * 解析祈愿链接，提取参数
 * @param {string} url 祈愿链接
 * @returns {object} 解析后的参数
 */
function parseGachaUrl(url) {
    const parsedUrl = new URL(url);
    const queryParams = new URLSearchParams(parsedUrl.search);
    const fragmentParams = new URLSearchParams(parsedUrl.hash.split("?")[1] || "");

    const getParam = (keySnake, keyCamel) => {
        return queryParams.get(keySnake) || fragmentParams.get(keySnake) ||
               queryParams.get(keyCamel) || fragmentParams.get(keyCamel) || "";
    };

    return {
        playerId: getParam("player_id", "playerId"),
        cardPoolId: getParam("resources_id", "cardPoolId"),
        cardPoolType: parseInt(getParam("gacha_type", "cardPoolType") || 0, 10),
        languageCode: getParam("lang", "languageCode") || "zh-Hans",
        serverId: getParam("svr_id", "serverId"),
        recordId: getParam("record_id", "recordId") || "0",
    };
}

module.exports = { parseGachaUrl, fetchAllGachaLogs, GACHA_TYPE_MAP };
