const gachaPityRules = (() => {
    const character = { base: .006, hard: 90, soft: 74, increase: .06 };
    const genshinWeapon = { base: .007, hard: 80, soft: 63, increase: .07 };
    const railWeapon = { base: .008, hard: 80, soft: 66, increase: .07 };
    const wuWa = { base: .008, hard: 80, soft: 66, increase: .04 };
    const frequency = { base: .01, hard: 80, soft: 65, increase: .07 };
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

function nextTopDrop(rule, pity) {
    if (!Number.isInteger(pity) || pity < 0 || pity >= rule.hard) return null;
    const remaining = rule.hard - pity;
    let survival = 1;
    let median = remaining;
    const chances = Array.from({ length: remaining }, (_, index) => {
        const pull = pity + index + 1;
        const increase = rule.soft ? Math.max(0, pull - rule.soft + 1) * rule.increase : 0;
        const probability = pull === rule.hard ? 1 : Math.min(1, rule.base + increase);
        const firstDrop = survival * probability;
        survival *= 1 - probability;
        if (survival <= .5 && median === remaining) median = index + 1;
        return firstDrop;
    });
    const maxima = [10, 30, 50, remaining].filter(limit => limit < remaining);
    maxima.push(remaining);
    let previous = 0;
    const entries = maxima.map(limit => {
        const label = previous + 1 === limit ? `第 ${limit} 抽` : `${previous + 1}–${limit} 抽`;
        const probability = chances.slice(previous, limit).reduce((sum, chance) => sum + chance, 0);
        previous = limit;
        return [label, probability];
    });
    return { entries, remaining, median, nextTen: chances.slice(0, 10).reduce((sum, chance) => sum + chance, 0) };
}

if (typeof module !== 'undefined') module.exports = { nextTopDrop, gachaPityRules };
