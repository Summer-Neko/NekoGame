// 白银之城破幕统计（2026-12-19 工作室信笺）。规则与后端 silverPools.js 保持一致。
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SilverStats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const CRYSTALS_PER_PULL = 160;
    const POOL_DEFS = {
        '2001': { id: '2001', name: '限时剧目', kind: 'character', hardPity: 100, basis: 'up', rate: 0.014, hasUp: true },
        '1001': { id: '1001', name: '固定剧目', kind: 'character', hardPity: 80, basis: 'any', rate: null, hasUp: false },
        '3001': { id: '3001', name: '限时独白', kind: 'motive', hardPity: 80, basis: 'up', rate: 0.015, hasUp: true },
        '1002': { id: '1002', name: '固定独白', kind: 'motive', hardPity: 80, basis: 'any', rate: null, hasUp: false },
        '4001': { id: '4001', name: '首演剧目', kind: 'character', hardPity: 50, basis: 'any', rate: null, hasUp: false }
    };
    const POOL_ORDER = ['2001', '1001', '3001', '1002', '4001'];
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

    function round(value, digits) {
        return Number(value.toFixed(digits));
    }

    function safePct(num, den) {
        return den ? round(num / den * 100, 1) : null;
    }

    function recordTime(record) {
        return String(record?.timestamp ?? record?.pulled_at ?? record?.time ?? '');
    }

    function recordFlag(value) {
        if (value === true || value === 1) return true;
        const text = String(value ?? '').trim().toLowerCase();
        return text === '1' || text === 'true';
    }

    function recordRarity(record) {
        const explicit = record?.quality_level ?? record?.rarity;
        if (explicit !== null && explicit !== undefined && explicit !== '') {
            const value = Number(explicit);
            if (Number.isFinite(value)) return value;
        }
        const level = Number(record?.level);
        if (level === 0) return 3;
        if (level === 1 || level === 2) return 4;
        if (level === 3 || level === 4) return 5;
        return 3;
    }

    function resolvePoolId(value) {
        const text = String(value ?? '').trim();
        if (POOL_DEFS[text]) return text;
        return POOL_BY_NAME[text]?.id || '';
    }

    /** 兼容数据库记录（带 position）和各类备份（无 position，已按时间正序）。 */
    function toChronological(records) {
        return [...(records || [])].sort((a, b) => {
            const timeA = recordTime(a);
            const timeB = recordTime(b);
            if (timeA !== timeB) return timeA < timeB ? -1 : 1;
            const positionA = Number(a.position);
            const positionB = Number(b.position);
            if (Number.isFinite(positionA) && Number.isFinite(positionB) && positionA !== positionB) {
                // position 越小越新：时间正序时同秒内较大的 position 在前。
                return positionB - positionA;
            }
            return 0;
        });
    }

    /**
     * @param {string} poolIdOrName 卡池 ID 或名称
     * @param {object[]} pulls 按时间正序（同秒旧 -> 新）排列的该卡池记录
     */
    function computePool(poolIdOrName, pulls) {
        const resolvedId = resolvePoolId(poolIdOrName);
        const pid = resolvedId || String(poolIdOrName ?? '');
        const first = pulls?.[0] || {};
        const definition = POOL_DEFS[pid] || {
            id: pid, name: String(first.card_pool_type || first.pool_name || pid || '其他卡池'),
            kind: 'character', hardPity: null, basis: 'any', rate: null, hasUp: false
        };
        const hard = definition.hardPity;
        const basis = definition.basis || 'any';
        const counts = { 3: 0, 4: 0, 5: 0 };
        const fiveStars = [];
        let upCount = 0;
        let offCount = 0;
        let pityAny = 0;
        let pityUp = 0;
        let historyError = false;
        pulls = pulls || [];
        for (let index = 0; index < pulls.length; index++) {
            const row = pulls[index];
            const rarity = recordRarity(row);
            const isUp = Boolean(definition.hasUp && recordFlag(row.is_up ?? row.isUp));
            if (Object.hasOwn(counts, rarity)) counts[rarity]++;
            pityAny++;
            if (basis === 'up') pityUp++;
            const reset = rarity === 5 && (basis !== 'up' || isUp);
            const counter = basis === 'up' ? pityUp : pityAny;
            const over = Boolean(hard && (counter > hard || (counter === hard && !reset)));
            if (over) historyError = true;
            if (rarity === 5) {
                const event = {
                    id: row.id,
                    pullNo: index + 1,
                    name: row.name ?? row.item_name ?? '',
                    itemType: row.item_type ?? row.item_type_name ?? '',
                    date: recordTime(row),
                    isUp,
                    isOver: over,
                    pity: pityAny,
                    first: fiveStars.length === 0,
                    overLimit: over
                };
                if (basis === 'up') event.upPity = pityUp;
                fiveStars.push(event);
                if (definition.hasUp) {
                    if (isUp) {
                        upCount++;
                        pityUp = 0;
                    } else {
                        offCount++;
                    }
                }
                pityAny = 0;
            }
        }
        const current = basis === 'up' ? pityUp : pityAny;
        const anchored = basis === 'up' ? upCount > 0 : fiveStars.length > 0;
        let status;
        if (!pulls.length) status = 'empty';
        else if (hard && current >= hard) status = 'invalid';
        else if (pid === '4001' && pulls.length >= hard) status = 'debut_limit';
        else status = anchored ? 'known' : 'lower_bound';
        const remaining = hard && (status === 'known' || status === 'lower_bound') ? hard - current : null;
        const fiveCount = counts[5];
        const lastFivePull = fiveStars.length ? fiveStars[fiveStars.length - 1].pullNo : 0;
        const avg5 = fiveCount ? round(lastFivePull / fiveCount, 2) : null;
        const expectedAvg = definition.rate ? round(1 / definition.rate, 1) : null;
        return {
            poolId: pid,
            poolName: definition.name,
            kind: definition.kind,
            hardPity: hard,
            basis,
            hasUp: Boolean(definition.hasUp),
            rate: definition.rate,
            total: pulls.length,
            counts,
            fiveStars,
            currentPity: current,
            pityStatus: status,
            historyError,
            sinceAny: pityAny,
            remaining,
            spentCrystals: pulls.length * CRYSTALS_PER_PULL,
            remainingCrystals: remaining === null ? null : remaining * CRYSTALS_PER_PULL,
            avg5,
            countedPulls: lastFivePull,
            expectedAvg,
            upCount,
            offCount,
            upRate: upCount + offCount ? safePct(upCount, upCount + offCount) : null
        };
    }

    function recordPoolId(record) {
        const explicit = resolvePoolId(record?.pool_id ?? record?.poolId);
        if (explicit) return explicit;
        const named = resolvePoolId(record?.card_pool_type ?? record?.pool_name ?? record?.pool);
        if (named) return named;
        return String(record?.pool_id ?? record?.card_pool_type ?? record?.pool_name ?? record?.pool ?? '其他卡池');
    }

    /** @param {object[]} records 任意顺序；同秒顺序由 position 或传入顺序决定。 */
    function computeAll(records) {
        const pulls = toChronological(records);
        const ids = [...POOL_ORDER];
        for (const row of pulls) {
            const pid = recordPoolId(row);
            if (pid && !ids.includes(pid)) ids.push(pid);
        }
        const pools = [];
        for (const pid of ids) {
            const subset = pulls.filter(row => recordPoolId(row) === pid);
            pools.push(computePool(pid, subset));
        }
        const counts = { 3: 0, 4: 0, 5: 0 };
        for (const row of pulls) {
            const rarity = recordRarity(row);
            if (Object.hasOwn(counts, rarity)) counts[rarity]++;
        }
        const fiveStars = [];
        let limitedUp = 0;
        let limitedOff = 0;
        for (const pool of pools) {
            for (const item of pool.fiveStars) {
                fiveStars.push({ ...item, poolId: pool.poolId, poolName: pool.poolName });
            }
            if (pool.hasUp) {
                limitedUp += pool.upCount;
                limitedOff += pool.offCount;
            }
        }
        fiveStars.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const total = pulls.length;
        const countedPulls = pools.reduce((sum, pool) => sum + pool.countedPulls, 0);
        return {
            pools,
            fiveStars,
            overall: {
                total,
                counts,
                spentCrystals: total * CRYSTALS_PER_PULL,
                avg5: counts[5] ? round(countedPulls / counts[5], 2) : null,
                limitedUp,
                limitedOff,
                limitedUpRate: limitedUp + limitedOff ? safePct(limitedUp, limitedUp + limitedOff) : null
            }
        };
    }

    return {
        CRYSTALS_PER_PULL, POOL_DEFS, POOL_ORDER, POOL_BY_NAME, POOL_NAME_ALIASES,
        toChronological, computePool, computeAll, recordPoolId, resolvePoolId, recordFlag
    };
});
