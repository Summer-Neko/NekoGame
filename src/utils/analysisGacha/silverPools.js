// 白银之城国服卡池定义（2026-12-19 工作室信笺）。
// 新增卡池时同时更新前端 src/js/gameTools/silverStats.js 中的同名定义。
const POOL_DEFS = {
    '2001': { id: '2001', name: '限时剧目', kind: 'character', hardPity: 100, basis: 'up', rate: 0.014, hasUp: true },
    '1001': { id: '1001', name: '固定剧目', kind: 'character', hardPity: 80, basis: 'any', rate: null, hasUp: false },
    '3001': { id: '3001', name: '限时独白', kind: 'motive', hardPity: 80, basis: 'up', rate: 0.015, hasUp: true },
    '1002': { id: '1002', name: '固定独白', kind: 'motive', hardPity: 80, basis: 'any', rate: null, hasUp: false },
    '4001': { id: '4001', name: '首演剧目', kind: 'character', hardPity: 50, basis: 'any', rate: null, hasUp: false }
};
const POOL_ORDER = ['2001', '1001', '3001', '1002', '4001'];
// 游戏内卡池名称（简体 / 繁体）。旧备份或其它工具的导出可能使用繁体名称。
const POOL_NAME_ALIASES = {
    '2001': ['限时剧目', '限時劇目'],
    '1001': ['固定剧目', '固定劇目'],
    '3001': ['限时独白', '限時獨白'],
    '1002': ['固定独白', '固定獨白'],
    '4001': ['首演剧目', '首演劇目']
};
const POOL_BY_NAME = {};
for (const [id, names] of Object.entries(POOL_NAME_ALIASES)) {
    for (const name of names) POOL_BY_NAME[name] = POOL_DEFS[id];
}
// 官方破幕记录页配色顺序：normal / purple / purple-up / yellow / yellow-up
const LEVEL_RARITY = { 0: 3, 1: 4, 2: 4, 3: 5, 4: 5 };
const LEVEL_IS_UP = { 0: false, 1: false, 2: true, 3: false, 4: true };
const CRYSTALS_PER_PULL = 160;

function normalizeLevel(level) {
    if (level === null || level === undefined || level === '') return null;
    const value = Number(level);
    return Number.isInteger(value) && value >= 0 && value <= 4 ? value : null;
}

function poolIdFor(value) {
    const text = String(value ?? '').trim();
    if (POOL_DEFS[text]) return text;
    return POOL_BY_NAME[text]?.id || '';
}

module.exports = {
    POOL_DEFS, POOL_ORDER, POOL_BY_NAME, POOL_NAME_ALIASES,
    LEVEL_RARITY, LEVEL_IS_UP, CRYSTALS_PER_PULL, normalizeLevel, poolIdFor
};
