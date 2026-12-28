// 白银之城破幕记录的校验、归一化、导入导出（不依赖 Electron / 数据库）。
'use strict';

const crypto = require('node:crypto');
const {
    POOL_DEFS, POOL_ORDER, POOL_BY_NAME, LEVEL_RARITY, LEVEL_IS_UP, normalizeLevel, poolIdFor
} = require('./silverPools');
const { parseStoredUid } = require('./silverIdentity');

const APP_VERSION = require('../../../package.json').version;
const pad2 = value => String(value).padStart(2, '0');

function formatParts(year, month, day, hour, minute, second) {
    const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day
        || date.getUTCHours() !== hour || date.getUTCMinutes() !== minute || date.getUTCSeconds() !== second) {
        throw new Error('无效日期或时间，请使用 YYYY-MM-DD HH:MM:SS。');
    }
    return [year, pad2(month), pad2(day)].join('-') + ' ' + [pad2(hour), pad2(minute), pad2(second)].join(':');
}

/** 归一化为区服时间，未标时区的时间已是当地时间。 */
function normalizeTimestamp(value, timezone = 8) {
    const text = String(value ?? '').trim().replace(/\//g, '-');
    if (!text) throw new Error('缺少抽卡时间。');
    const naive = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?$/.exec(text);
    if (naive) {
        return formatParts(Number(naive[1]), Number(naive[2]), Number(naive[3]), Number(naive[4]), Number(naive[5]),
            Number(naive[6] || 0));
    }
    const zoned = /^(\d{4}-\d{1,2}-\d{1,2})[ T](\d{1,2}:\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})$/i.exec(text);
    if (zoned) {
        let [datePart, timePart] = [zoned[1], zoned[2] + ':' + (zoned[3] || '00')];
        const zone = zoned[4].toUpperCase();
        const offset = zone === 'Z' ? 'Z' : zone.includes(':') ? zone : zone.slice(0, 3) + ':' + zone.slice(3);
        const date = new Date(datePart.replace(/-(\d)(?=-|T)/g, '-0$1') + 'T' + timePart.replace(/^(\d):/, '0$1:') + offset);
        if (Number.isNaN(date.getTime())) throw new Error('无效日期或时间，请使用 YYYY-MM-DD HH:MM:SS。');
        const local = new Date(date.getTime() + timezone * 3600 * 1000);
        return formatParts(local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate(),
            local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds());
    }
    throw new Error('无效日期或时间，请使用 YYYY-MM-DD HH:MM:SS。');
}

function beijingNow() {
    return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

function parseFlag(value) {
    if (value === true || value === 1) return true;
    if (value === false || value === 0) return false;
    const text = String(value ?? '').trim().toLowerCase();
    if (text === '1' || text === 'true') return true;
    if (text === '0' || text === 'false' || text === '') return false;
    throw new Error('UP 标记应为 0/1 或 true/false。');
}

function levelFromRarity(rarity, isUp) {
    if (rarity === 3) return isUp ? null : 0;
    if (rarity === 4) return isUp ? 2 : 1;
    if (rarity === 5) return isUp ? 4 : 3;
    return null;
}

function levelForRecord(record) {
    const rarity = Number(record.quality_level ?? record.rarity);
    const isUp = Boolean(record.is_up);
    return levelFromRarity(rarity, isUp) ?? normalizeLevel(record.level) ?? 0;
}

function assignIds(newestFirst) {
    const counts = new Map();
    const stampCounts = new Map();
    return newestFirst.map((record, index) => {
        const seen = stampCounts.get(record.timestamp) || 0;
        stampCounts.set(record.timestamp, seen + 1);
        const key = JSON.stringify([record.card_pool_type, record.timestamp, record.name, record.item_type || '']);
        const occurrence = (counts.get(key) || 0) + 1;
        counts.set(key, occurrence);
        return { ...record, id: key + occurrence, position: index, seen_order: seen };
    });
}

/**
 * 校验一个卡池的官方快照（接口返回的新 -> 旧顺序），返回带稳定 id / position 的记录。
 * 顺序、星级或字段异常时整池拒绝，调用方保留旧数据。
 */
function normalizeOfficialRows(poolId, rows, timezone = 8) {
    const definition = POOL_DEFS[String(poolId)];
    if (!definition) throw new Error('未知卡池。');
    if (!Array.isArray(rows)) throw new Error('官方记录格式异常。');
    const counts = new Map();
    const stampCounts = new Map();
    let previousTime = null;
    const output = [];
    rows.forEach((raw, index) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('官方记录格式异常。');
        const level = normalizeLevel(raw.level);
        if (level === null) throw new Error('官方记录星级异常，已保留原数据。');
        const name = String(raw.item_name ?? raw.name ?? '').trim();
        if (!name) throw new Error('官方记录缺少物品名称，已保留原数据。');
        const type = raw.item_type_name == null && raw.item_type == null && raw.type == null
            ? '' : String(raw.item_type_name ?? raw.item_type ?? raw.type).trim();
        const timestamp = normalizeTimestamp(raw.date ?? raw.timestamp ?? raw.pulled_at ?? raw.time, timezone);
        if (previousTime && timestamp > previousTime) throw new Error('官方记录时间顺序异常，已保留原数据。');
        previousTime = timestamp;
        const rarity = LEVEL_RARITY[level];
        const isUp = LEVEL_IS_UP[level];
        if (isUp && (rarity === 3 || !definition.hasUp)) throw new Error('官方记录 UP 标记异常，已保留原数据。');
        const seen = stampCounts.get(timestamp) || 0;
        stampCounts.set(timestamp, seen + 1);
        const key = JSON.stringify([definition.name, timestamp, name, type]);
        const occurrence = (counts.get(key) || 0) + 1;
        counts.set(key, occurrence);
        output.push({
            id: key + occurrence,
            name,
            card_pool_type: definition.name,
            pool_id: definition.id,
            item_type: type,
            timestamp,
            quality_level: rarity,
            level,
            is_up: isUp,
            timezone,
            position: index,
            seen_order: seen
        });
    });
    return output;
}

function parsePoolRows(rawList, fallbackUid, timezone) {
    // v2 JSON / 纯记录数组
    const parsed = rawList.map((raw, index) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('第 ' + (index + 1) + ' 条记录格式无效。');
        if (raw.uid != null && String(raw.uid) !== fallbackUid) throw Error('记录 UID 与导入账号不一致。');
        const name = String(raw.item_name ?? raw.name ?? '').trim();
        if (!name) throw new Error('第 ' + (index + 1) + ' 条记录缺少物品名称。');
        const rawPool = raw.pool_id ?? raw.poolId ?? raw.pool ?? raw.pool_name ?? raw.poolName
            ?? raw.pool_type_name ?? raw.card_pool_type;
        const poolId = poolIdFor(rawPool);
        if (!poolId) throw new Error('第 ' + (index + 1) + ' 条记录的卡池未知。');
        const definition = POOL_DEFS[poolId];
        let level = normalizeLevel(raw.level);
        let rarity = raw.rarity ?? raw.rarity_num ?? raw.quality_level;
        rarity = rarity === null || rarity === undefined || rarity === '' ? null : Number(rarity);
        const hasUpValue = raw.is_up ?? raw.isUp ?? raw.up;
        let isUp = hasUpValue === null || hasUpValue === undefined || hasUpValue === '' ? null : parseFlag(hasUpValue);
        if (level !== null) {
            const mappedRarity = LEVEL_RARITY[level];
            const mappedUp = LEVEL_IS_UP[level];
            if (rarity !== null && rarity !== mappedRarity) throw new Error('第 ' + (index + 1) + ' 条记录星级与 level 冲突。');
            if (isUp !== null && isUp !== mappedUp) throw new Error('第 ' + (index + 1) + ' 条记录 UP 与 level 冲突。');
            rarity = mappedRarity;
            isUp = mappedUp;
        } else {
            if (![3, 4, 5].includes(rarity)) throw new Error('第 ' + (index + 1) + ' 条记录星级应为 3、4 或 5。');
            if (isUp === null) isUp = false;
            if (rarity === 3 && isUp) throw new Error('第 ' + (index + 1) + ' 条记录的三星不能标记为 UP。');
            level = levelFromRarity(rarity, isUp);
        }
        if (isUp && !definition.hasUp) throw new Error('第 ' + (index + 1) + ' 条记录的卡池不支持 UP 标记。');
        const timestamp = normalizeTimestamp(raw.pulled_at ?? raw.date ?? raw.time ?? raw.timestamp, timezone);
        const type = raw.item_type ?? raw.item_type_name ?? raw.type;
        const orderRaw = raw.seen_order ?? raw.seenOrder;
        let order = null;
        if (orderRaw !== null && orderRaw !== undefined && orderRaw !== '') {
            order = Number(orderRaw);
            if (!Number.isSafeInteger(order)) throw new Error('第 ' + (index + 1) + ' 条记录的同秒位置无效。');
        }
        return {
            name,
            card_pool_type: definition.name,
            pool_id: definition.id,
            item_type: type == null ? '' : String(type).trim(),
            timestamp,
            quality_level: rarity,
            level,
            is_up: isUp,
            ...(timezone != null ? { timezone } : {}),
            _order: order,
            _index: index
        };
    });
    const explicit = parsed.length > 0 && parsed.every(record => record._order !== null);
    let newestFirst;
    if (explicit) {
        newestFirst = [...parsed].sort((a, b) => b.timestamp.localeCompare(a.timestamp)
            || a._order - b._order || a._index - b._index);
    } else {
        const first = parsed[0]?.timestamp;
        const last = parsed.at(-1)?.timestamp;
        // 旧版按时间正序导出；没有 seen_order 时只能按文件顺序恢复同秒组。
        const ascending = Boolean(first && last && first < last);
        newestFirst = [...parsed].sort((a, b) => b.timestamp.localeCompare(a.timestamp)
            || (ascending ? b._index - a._index : a._index - b._index));
    }
    return assignIds(newestFirst.map(({ _order, _index, ...record }) => record));
}

function parseOldLogData(data, fallbackUid) {
    const rawList = data.log_data ?? data.data?.log_data;
    const newestFirst = rawList.map((raw, index) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('第 ' + (index + 1) + ' 条记录格式无效。');
        if (raw.uid != null && String(raw.uid) !== fallbackUid) throw Error('记录 UID 与导入账号不一致。');
        const level = normalizeLevel(raw.level);
        if (level === null) throw new Error('第 ' + (index + 1) + ' 条记录 level 无效。');
        const name = String(raw.item_name ?? raw.name ?? '').trim();
        if (!name) throw new Error('第 ' + (index + 1) + ' 条记录缺少物品名称。');
        const type = raw.item_type_name ?? raw.item_type ?? raw.type;
        const rawPool = raw.pool_type_name ?? raw.pool ?? raw.pool_name ?? raw.card_pool_type ?? raw.pool_id;
        const poolId = poolIdFor(raw.pool_id) || poolIdFor(rawPool);
        const definition = POOL_DEFS[poolId];
        if (LEVEL_IS_UP[level] && definition && !definition.hasUp) {
            throw new Error('第 ' + (index + 1) + ' 条记录的卡池不支持 UP 标记。');
        }
        return {
            name,
            card_pool_type: definition?.name || String(rawPool || '其他卡池').trim(),
            pool_id: poolId || '',
            item_type: type == null ? '' : String(type).trim(),
            timestamp: normalizeTimestamp(raw.date ?? raw.timestamp ?? raw.time ?? raw.pulled_at),
            quality_level: LEVEL_RARITY[level],
            level,
            is_up: LEVEL_IS_UP[level]
        };
    });
    return assignIds(newestFirst);
}

function rawPoolSnapshot(data) {
    const output = [];
    const entries = Object.entries(data.pools);
    const ordered = [...POOL_ORDER.map(id => [id, data.pools[id]]), ...entries.filter(([id]) => !POOL_ORDER.includes(id))];
    for (const [poolId, block] of ordered) {
        if (block === undefined) continue;
        const rows = Array.isArray(block) ? block : block?.rows;
        if (!Array.isArray(rows)) throw new Error('卡池快照格式无效。');
        output.push(...normalizeOfficialRows(poolId, rows));
    }
    return output;
}

/**
 * 解析 NekoGame 导出、SilverPalaceGachaStats v2 JSON、旧版 log_data 或原始卡池快照。
 * @returns {{uid: string, records: object[]}} records 为新 -> 旧顺序，带 id / position。
 */
function parseSilverImport(data, fallbackUid) {
    if (!data || typeof data !== 'object') throw new Error('文件内容不是有效的破幕记录。');
    const uigfSections = data.silverpalace ?? data.silver_palace ?? data.silver ?? data.sp;
    if (Array.isArray(uigfSections)) {
        const sectionKey = item => {
            const raw = String(item?.uid ?? '').trim();
            return item?.channel === 'global' && ['asia', 'hmt', 'eu', 'na'].includes(item?.region)
                ? item.region + ' ' + raw : raw;
        };
        const section = uigfSections.find(item => sectionKey(item) === String(fallbackUid))
            || uigfSections[0];
        if (!section || !Array.isArray(section.list)) throw new Error('未能识别的破幕记录文件格式。');
        const uid = String(section.uid ?? fallbackUid ?? '').trim();
        if (!/^\d{1,24}$/.test(uid)) throw new Error('文件缺少有效的角色 UID。');
        const rawList = section.list.map(item => {
            if (!item || typeof item !== 'object') throw new Error('破幕记录格式无效。');
            if (item.uid != null && String(item.uid) !== uid) throw Error('记录 UID 与导入账号不一致。');
            return {
                pool_id: item.gacha_type ?? item.gacha_id ?? item.uigf_gacha_type ?? item.pool_id,
                item_name: item.name ?? item.item_name,
                item_type: item.item_type ?? item.item_type_name,
                rarity: item.rank_type ?? item.rarity,
                is_up: item.is_up,
                level: item.level,
                pulled_at: item.time ?? item.pulled_at,
                seen_order: item.seen_order
            };
        });
        const timezone = [8, 1, -5].includes(section.timezone) ? section.timezone : undefined;
        const storedUid = section.channel === 'global'
            && ['asia', 'hmt', 'eu', 'na'].includes(section.region) ? section.region + ' ' + uid : uid;
        return { uid: storedUid, records: parsePoolRows(rawList, uid, timezone) };
    }
    let uidSource = data.account?.role_id ?? data.role_id ?? data.uid ?? data.player_id
        ?? data.data?.role_id ?? data.data?.account?.role_id;
    if (uidSource === undefined && !Array.isArray(data)) uidSource = fallbackUid;
    if (Array.isArray(data) && fallbackUid !== undefined) uidSource = fallbackUid;
    const uid = String(uidSource ?? '').trim();
    let records;
    if (Array.isArray(data)) {
        records = parsePoolRows(data, uid);
    } else if (data.pools && typeof data.pools === 'object') {
        records = rawPoolSnapshot(data);
    } else if (Array.isArray(data.records)) {
        records = parsePoolRows(data.records, uid);
    } else if (Array.isArray(data.log_data) || Array.isArray(data.data?.log_data)) {
        records = parseOldLogData(data, uid);
    } else {
        throw new Error('未能识别的破幕记录文件格式。');
    }
    if (!/^\d{1,24}$/.test(uid)) throw new Error('文件缺少有效的角色 UID。');
    return { uid, records };
}

// Only parse files selected by the user. Never infer the Bilibili UID from a CN selection.
function parseBiliImport(data, suppliedUid = '') {
    const expected = String(suppliedUid || '').trim();
    if (expected && !/^\d{1,24}$/.test(expected)) throw Error('请检查角色 UID。');
    let parsed;
    if (Array.isArray(data?.pages) || Array.isArray(data?.data?.log_data) || Array.isArray(data?.log_data)) {
        const pages = data.pages ?? [data];
        if (!Array.isArray(pages) || !pages.length) throw Error('文件中没有记录页。');
        const uids = new Set();
        const addUid = value => { if (value != null) uids.add(String(value).trim()); };
        const rows = [];
        const cursors = new Set();
        let previous = '';
        let pool;
        function checkPool(value) {
            if (value == null || value === '') return;
            const id = poolIdFor(value);
            if (!POOL_ORDER.includes(id) || (pool && pool !== id)) throw Error('文件中卡池不明确或不一致。');
            pool = id;
        }
        for (const source of [data, ...pages]) {
            addUid(source?.uid);
            addUid(source?.role_id);
            addUid(source?.account?.role_id);
            addUid(source?.data?.role_id);
            addUid(source?.data?.account?.role_id);
            checkPool(source?.pool_id);
            checkPool(source?.data?.pool_id);
        }
        for (const [index, response] of pages.entries()) {
            const body = response?.data ?? response;
            if (!Array.isArray(body?.log_data) || (response.code != null && Number(response.code) !== 0)) {
                throw Error('第 ' + (index + 1) + ' 页不是有效的破幕记录。');
            }
            const page = response.page ?? body.page ?? body.current_page;
            const cursor = response.cursor ?? body.cursor;
            const next = body.next_cursor;
            const more = next != null && next !== '' && next !== 0;
            if ((page != null && Number(page) !== index + 1) ||
                (pages.length > 1 && page == null && cursor == null) ||
                (cursor != null && String(cursor) !== previous) ||
                (index === 0 && Number(body.total_page) > pages.length) ||
                more !== (index < pages.length - 1) || (more && cursors.has(String(next))) ||
                (pages.length > 1 && !body.log_data.length)) {
                throw Error('破幕记录分页缺失、重复或顺序错误，未导入。');
            }
            if (more) cursors.add(String(next));
            previous = String(next);
            for (const row of body.log_data) {
                addUid(row?.uid);
                addUid(row?.role_id);
                checkPool(row?.pool_id);
                checkPool(poolIdFor(row?.pool_type_name));
                if (!pool) throw Error('文件中缺少卡池信息。');
                rows.push(row);
            }
        }
        if (expected) addUid(expected);
        if (uids.size !== 1 || !/^\d{1,24}$/.test([...uids][0])) throw Error('文件缺少角色 UID 或 UID 不一致。');
        parsed = { uid: [...uids][0], records: rows.length ? normalizeOfficialRows(pool, rows) : [] };
    } else {
        parsed = parseSilverImport(data, expected || undefined);
    }
    const uid = parsed.uid;
    if (expected && expected !== uid) throw Error('文件中的 UID 与填写的 B 服角色不一致。');
    return { uid, records:parsed.records };
}

function numericRecordId(seed) {
    const hex = crypto.createHash('sha1').update(String(seed)).digest('hex').slice(0, 16);
    return (BigInt('0x' + hex) % 9000000000000000000n + 1000000000000000000n).toString();
}

/**
 * 生成符合 UIGF v4 结构的导出内容：info + 游戏数组（uid / timezone / lang / list）。
 * UIGF 暂未定义白银之城的正式游戏代号，这里沿用 UIGF 字段结构并使用 silverpalace 作为游戏段名。
 * records 为新 -> 旧顺序。
 */
function buildExportPayload(uid, records) {
    const groups = new Map();
    for (const record of records) {
        const poolId = poolIdFor(record.pool_id) || poolIdFor(record.card_pool_type) || '';
        const key = poolId || String(record.card_pool_type || '');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(record);
    }
    const combined = [];
    for (const [key, list] of groups) {
        const newestFirst = [...list].sort((a, b) => {
            const timeA = normalizeTimestamp(a.timestamp ?? a.time ?? a.pulled_at);
            const timeB = normalizeTimestamp(b.timestamp ?? b.time ?? b.pulled_at);
            return timeB.localeCompare(timeA) || (Number(a.position) || 0) - (Number(b.position) || 0);
        });
        const counters = new Map();
        const chronological = newestFirst.map(record => {
            const pulledAt = normalizeTimestamp(record.timestamp ?? record.time ?? record.pulled_at);
            const seen = counters.get(pulledAt) || 0;
            counters.set(pulledAt, seen + 1);
            return { record, pulledAt, seen };
        }).reverse();
        for (const { record, pulledAt, seen } of chronological) {
            const definition = POOL_DEFS[key];
            const level = levelForRecord(record);
            combined.push({
                pool_id: definition?.id || key,
                pool_name: definition?.name || String(record.card_pool_type || key),
                item_type: String(record.item_type || ''),
                item_name: String(record.name || record.item_name || ''),
                rarity: Number(record.quality_level ?? LEVEL_RARITY[level]),
                is_up: Boolean(record.is_up),
                level,
                pulled_at: pulledAt,
                source: 'official',
                seen_order: seen,
                _seed: record.id || JSON.stringify([key, pulledAt, record.name, record.item_type, seen])
            });
        }
    }
    combined.sort((a, b) => a.pulled_at.localeCompare(b.pulled_at)
        || b.seen_order - a.seen_order || a.pool_id.localeCompare(b.pool_id));
    const stored = parseStoredUid(uid);
    const exportUid = stored?.rawUid ?? String(uid);
    return {
        info: {
            export_timestamp: Math.floor(Date.now() / 1000),
            export_app: 'NekoGame',
            export_app_version: APP_VERSION,
            version: 'v4.0'
        },
        silverpalace: [{
            uid: exportUid,
            ...(stored?.kind === 'global' ? { channel: 'global', region: stored.region } : {}),
            timezone: records.find(record => record.timezone != null)?.timezone ?? 8,
            lang: 'zh-cn',
            list: combined.map(item => ({
                uigf_gacha_type: String(item.pool_id),
                gacha_type: String(item.pool_id),
                gacha_id: String(item.pool_id),
                item_id: '',
                count: '1',
                time: item.pulled_at,
                name: item.item_name,
                item_type: item.item_type,
                rank_type: String(item.rarity),
                id: numericRecordId(item._seed),
                level: String(item.level),
                is_up: item.is_up,
                pool_name: item.pool_name,
                seen_order: String(item.seen_order)
            }))
        }]
    };
}

module.exports = {
    normalizeTimestamp,
    parseFlag,
    levelFromRarity,
    levelForRecord,
    assignIds,
    normalizeOfficialRows,
    parseSilverImport,
    parseBiliImport,
    buildExportPayload,
    numericRecordId,
    POOL_DEFS,
    POOL_ORDER,
    POOL_BY_NAME,
    LEVEL_RARITY,
    LEVEL_IS_UP
};
