// https://silverpalace.elementagames.com/zh-tw/newsDetail?id=375
// The official endpoints do not determine the intermediate hazards. Fit a monotone
// power curve so that E[first target] = 1 / the published consolidated rate.
function silverCurve(base, hard, peak, consolidated) {
    const soft = 66;
    const rate = (pull, exponent) => base + (peak - base) * ((pull - soft + 1) / (hard - soft)) ** exponent;
    let low = 0, high = 16;
    for (let step = 0; step < 40; step++) {
        const power = (low + high) / 2;
        let expected = 0, survival = 1;
        for (let pull = 1; pull <= hard; pull++) {
            expected += survival;
            if (pull < hard) survival *= 1 - (pull < soft ? base : rate(pull, power));
        }
        if (expected < 1 / consolidated) low = power;
        else high = power;
    }
    return { base, hard, soft, peak, consolidated, estimate: pull => rate(pull, high) };
}

const gachaPityRules = (() => {
    const character = { base: .006, hard: 90, soft: 74, increase: .06 };
    const genshinWeapon = { base: .007, hard: 80, soft: 63, increase: .07 };
    const railWeapon = { base: .008, hard: 80, soft: 66, increase: .07 };
    const wuWa = { base: .008, hard: 80, soft: 66, increase: .04 };
    const frequency = { base: .01, hard: 80, soft: 65, increase: .06 };
    const ode = { base: .006, hard: 70 };

    return {
        genshin: {
            '角色活动祈愿': character, '常驻祈愿': character, '集录祈愿': character,
            '武器活动祈愿': genshinWeapon
        },
        starRail: {
            '角色活动跃迁': character, '角色联动跃迁': character, '常驻跃迁': character,
            '光锥活动跃迁': railWeapon, '光锥联动跃迁': railWeapon,
            '新手跃迁': { base: .006, hard: 50, once: true }
        },
        wuWa: {
            '角色活动唤取': wuWa, '武器活动唤取': wuWa, '角色联动唤取': wuWa, '武器联动唤取': wuWa,
            '角色常驻唤取': wuWa, '武器常驻唤取': wuWa, '角色新旅唤取': wuWa, '武器新旅唤取': wuWa,
            '新手唤取': { base: .008, hard: 50, once: true },
            '新手自选唤取': { ...wuWa, once: true }, '感恩定向唤取': { ...wuWa, once: true }
        },
        zzz: {
            '独家频段': character, '独家重映': character, '常驻频段': character,
            '音擎频段': frequency, '音擎回响': frequency, '邦布频段': frequency
        },
        miliastra: { '常驻颂愿': ode, '活动颂愿': ode },
        silver: {
            '限时剧目': silverCurve(.004, 100, .30, .014),
            '限时独白': silverCurve(.004, 80, .144, .015),
            '固定剧目': silverCurve(.008, 80, .358, .018),
            '固定独白': silverCurve(.008, 80, .358, .018),
            '首演剧目': { base: .008, hard: 50 }
        }
    };
})();

const gachaFeaturedRules = {
    genshin: {
        '角色活动祈愿': { chance: .55, note: '未触发大保底时按含捕获明光的综合概率估算。' },
        '武器活动祈愿': { chance: .75, note: '任一当期 UP 武器，未计入神铸定轨。' },
        '集录祈愿': { chance: .5, unknown: true, note: '按当期定轨命定值为零估算，抽歪后下次五星必中。' }
    },
    starRail: {
        '角色活动跃迁': { chance: .5 }, '角色联动跃迁': { chance: .5 },
        '光锥活动跃迁': { chance: .75 }, '光锥联动跃迁': { chance: .75 }
    },
    wuWa: {
        '角色活动唤取': { chance: .5 }, '角色联动唤取': { chance: .5 }, '角色新旅唤取': { chance: .5, once: true },
        '武器活动唤取': { chance: 1 }, '武器联动唤取': { chance: 1 }, '武器新旅唤取': { chance: 1, once: true }
    },
    zzz: {
        '独家频段': { chance: .5 }, '音擎频段': { chance: .75 }, '邦布频段': { chance: 1 },
        '独家重映': { chance: .5, unknown: true, note: '按常规保底估算，未计入当期首次 S 级福利保底。' },
        '音擎回响': { chance: .75, unknown: true, note: '按常规保底估算，未计入当期首次 S 级福利保底。' }
    },
    miliastra: { '活动颂愿': { chance: 1 } }
};

const personalOddsThreshold = 600;
const softPityCeiling = .99;

function personalTopDropRates(rule, draws, topRank, featuredOnly = false) {
    if (draws.length <= personalOddsThreshold) return null;
    const risk = Array(rule.hard + 1).fill(0);
    const drops = Array(rule.hard + 1).fill(0);
    const isTarget = draw => draw.rank === topRank && (!featuredOnly || draw.isStandard === false);
    let cycles = 0;
    for (const draw of draws) {
        // The first logged drop has an unknown starting count. Use complete intervals only.
        const interval = featuredOnly ? draw.featuredInterval : draw.interval;
        if (!isTarget(draw) || !Number.isInteger(interval) || interval < 1 || interval > rule.hard) continue;
        risk[1]++;
        if (interval < rule.hard) risk[interval + 1]--;
        drops[interval]++;
        cycles++;
    }
    if (!cycles) return null;
    const ongoing = draws.findIndex(isTarget);
    if (ongoing > 0 && ongoing < rule.hard) {
        risk[1]++;
        risk[ongoing + 1]--;
    }

    let exposure = 0;
    const priorWeight = 40;
    const rates = risk.map((change, pull) => {
        exposure += change;
        if (!pull || pull === rule.hard || !exposure) return undefined;
        const reference = nextDropRate(rule, pull);
        return Math.min(softPityCeiling, (priorWeight * reference + drops[pull]) / (priorWeight + exposure));
    });
    return { rates, cycles };
}

function nextDropRate(rule, pull) {
    if (pull === rule.hard) return 1;
    if (rule.estimate) return pull < rule.soft ? rule.base : rule.estimate(pull);
    const increase = rule.soft ? Math.max(0, pull - rule.soft + 1) * rule.increase : 0;
    // Only the published hard guarantee is treated as certain.
    return Math.min(softPityCeiling, rule.base + increase);
}

function rarityDrops(rule, pity, personalRates) {
    let survival = 1;
    return Array.from({ length: rule.hard - pity }, (_, index) => {
        const pull = pity + index + 1;
        const chance = pull === rule.hard ? 1 : personalRates?.[pull] ?? nextDropRate(rule, pull);
        const firstDrop = survival * chance;
        survival *= 1 - chance;
        return { chance, firstDrop, cumulative: 1 - survival };
    });
}

function curveFromDistribution(distribution) {
    // Sum from the tail so small remaining probabilities do not vanish through subtraction.
    let tail = 0;
    return distribution.map(() => null).map((_, index) => {
        const key = distribution.length - 1 - index;
        const firstDrop = distribution[key];
        tail += firstDrop;
        return { key, firstDrop, tail };
    }).sort((a, b) => a.key - b.key).map(({ key, firstDrop, tail: after }) => {
        const before = after - firstDrop;
        const cumulative = before > 0 ? Math.min(1 - Number.EPSILON, Math.max(0, 1 - before)) : 1;
        return { chance: after ? firstDrop / after : 0, firstDrop, cumulative };
    });
}

function buildForecast(rule, curve, remaining) {
    const horizon = curve.length;
    const cutoffs = remaining <= 30 ? [5, 10, remaining, remaining + 20, remaining + 50]
        : [10, 30, 50, 70, rule.hard, rule.hard + 40];
    const maxima = [...new Set(cutoffs.filter(limit => limit > 0 && limit < horizon))].sort((a, b) => a - b);
    maxima.push(horizon);
    let previous = 0;
    const entries = maxima.map(limit => {
        const label = previous + 1 === limit ? `第 ${limit} 抽` : `${previous + 1}–${limit} 抽`;
        const probability = curve.slice(previous, limit).reduce((sum, point) => sum + point.firstDrop, 0);
        previous = limit;
        return [label, probability];
    });
    return {
        entries, remaining: horizon, curve,
        median: curve.findIndex(point => point.cumulative >= .5) + 1,
        expected: curve.reduce((sum, point, index) => sum + (index + 1) * point.firstDrop, 0),
        nextPull: curve[0].chance,
        nextTen: curve[Math.min(10, horizon) - 1].cumulative
    };
}

function nextTopDrop(rule, pity, personalRates, featuredChance = 1) {
    if (!Number.isInteger(pity) || pity < 0 || pity >= rule.hard) return null;
    const remaining = rule.hard - pity;
    let curve = rarityDrops(rule, pity, personalRates);
    if (featuredChance < 1) {
        // A loss resets rarity pity; the next top-rarity drop is guaranteed featured.
        const guaranteed = rarityDrops(rule, 0, personalRates);
        const distribution = Array(remaining + rule.hard).fill(0);
        curve.forEach((point, index) => {
            distribution[index] += point.firstDrop * featuredChance;
            guaranteed.forEach((second, secondIndex) => {
                distribution[index + secondIndex + 1] += point.firstDrop * (1 - featuredChance) * second.firstDrop;
            });
        });
        curve = curveFromDistribution(distribution);
    }
    return buildForecast(rule, curve, remaining);
}

/**
 * 以限定 UP 为目标：输入“距上次 UP 的抽数”（0 ~ 2*hard-1）。
 * 在已经连续 sinceUp 抽没有 UP 的条件下，对“还没出过金”和“此前歪过一次、当前大保底”两种状态做条件概率混合。
 * 这样即使距上次 UP 已超过一个硬保底（例如歪了之后又垫了抽），也不会被错误地判为无效。
 */
function nextFeaturedDrop(rule, sinceUp, personalRates, featuredChance = 1) {
    if (!Number.isInteger(sinceUp) || sinceUp < 0 || sinceUp >= rule.hard * 2) return null;
    if (!(featuredChance > 0 && featuredChance < 1)) return nextTopDrop(rule, sinceUp, personalRates, 1);
    const firstCurve = rarityDrops(rule, 0, personalRates);
    const survival = pulls => pulls <= 0 ? 1 : pulls >= rule.hard ? 0 : 1 - firstCurve[pulls - 1].cumulative;
    const horizon = rule.hard * 2 - sinceUp;
    const distribution = Array(horizon).fill(0);
    let total = 0;
    const addState = (weight, state) => {
        if (!(weight > 0) || !state) return;
        total += weight;
        state.curve.forEach((point, index) => { distribution[index] += weight * point.firstDrop; });
    };
    // 状态一：到当前为止还没有出过金，下一金仍可能是 UP 或歪。
    if (sinceUp < rule.hard) addState(survival(sinceUp), nextTopDrop(rule, sinceUp, personalRates, featuredChance));
    // 状态二：此前出过金但歪了，并且之后还没有再出金；此时下一金必为 UP。
    for (let lostAt = 1; lostAt <= Math.min(sinceUp, rule.hard); lostAt++) {
        const pity = sinceUp - lostAt;
        if (pity < 0 || pity >= rule.hard) continue;
        const weight = firstCurve[lostAt - 1].firstDrop * (1 - featuredChance) * survival(pity);
        addState(weight, nextTopDrop(rule, pity, personalRates, 1));
    }
    if (!(total > 0)) return null;
    return buildForecast(rule, curveFromDistribution(distribution.map(value => value / total)), rule.hard);
}

if (typeof module !== 'undefined') module.exports = {
    nextTopDrop, nextFeaturedDrop, personalTopDropRates, gachaPityRules, gachaFeaturedRules, nextDropRate, rarityDrops
};
