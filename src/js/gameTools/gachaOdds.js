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
            '角色常驻唤取': wuWa, '武器常驻唤取': wuWa,
            '新手唤取': { base: .008, hard: 50, once: true },
            '新手自选唤取': { ...wuWa, once: true }, '感恩定向唤取': { ...wuWa, once: true }
        },
        zzz: {
            '独家频段': character, '独家重映': character, '常驻频段': character,
            '音擎频段': frequency, '音擎回响': frequency, '邦布频段': frequency
        },
        miliastra: { '常驻颂愿': ode, '活动颂愿': ode }
    };
})();

const personalOddsThreshold = 600;
const softPityCeiling = .99;

function personalTopDropRates(rule, draws, topRank) {
    if (draws.length <= personalOddsThreshold) return null;
    const risk = Array(rule.hard + 1).fill(0);
    const drops = Array(rule.hard + 1).fill(0);
    let cycles = 0;
    for (const draw of draws) {
        // The first logged drop has an unknown starting count. Use complete intervals only.
        if (draw.rank !== topRank || !Number.isInteger(draw.interval) || draw.interval < 1 || draw.interval > rule.hard) continue;
        risk[1]++;
        if (draw.interval < rule.hard) risk[draw.interval + 1]--;
        drops[draw.interval]++;
        cycles++;
    }
    if (!cycles) return null;
    const ongoing = draws.findIndex(draw => draw.rank === topRank);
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
    const increase = rule.soft ? Math.max(0, pull - rule.soft + 1) * rule.increase : 0;
    // Only the published hard guarantee is treated as certain.
    return Math.min(softPityCeiling, rule.base + increase);
}

function nextTopDrop(rule, pity, personalRates) {
    if (!Number.isInteger(pity) || pity < 0 || pity >= rule.hard) return null;
    const remaining = rule.hard - pity;
    let survival = 1;
    const curve = Array.from({ length: remaining }, (_, index) => {
        const pull = pity + index + 1;
        const chance = pull === rule.hard ? 1 : personalRates?.[pull] ?? nextDropRate(rule, pull);
        const firstDrop = survival * chance;
        survival *= 1 - chance;
        return { chance, firstDrop, cumulative: 1 - survival };
    });
    const maxima = [10, 30, 50, 70].filter(limit => limit < remaining);
    maxima.push(remaining);
    let previous = 0;
    const entries = maxima.map(limit => {
        const label = previous + 1 === limit ? `第 ${limit} 抽` : `${previous + 1}–${limit} 抽`;
        const probability = curve.slice(previous, limit).reduce((sum, point) => sum + point.firstDrop, 0);
        previous = limit;
        return [label, probability];
    });
    return {
        entries, remaining, curve,
        median: curve.findIndex(point => point.cumulative >= .5) + 1,
        nextPull: curve[0].chance,
        nextTen: curve[Math.min(10, remaining) - 1].cumulative
    };
}

if (typeof module !== 'undefined') module.exports = { nextTopDrop, personalTopDropRates, gachaPityRules };
