const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../src/js/gameTools/gachaAnalysis.js'), 'utf8');
const context = { NekoCharts: { dates: () => ['2026-11-09', '2026-12-08'] } };
const { preparePoolDraws, summarizeGachaDraws, gachaDateRange, makeDrawTrend } = vm.runInNewContext(
    script + '\n({ preparePoolDraws, summarizeGachaDraws, gachaDateRange, makeDrawTrend })', context
);

function pull(day, quality, name = 'item') {
    return { timestamp: day + ' 16:05:00', quality_level: quality, name };
}

test('computes intervals from the complete pool before applying a date filter', () => {
    const records = [
        pull('2026-11-02', 5, 'featured'),
        pull('2026-12-03', 5, 'featured'),
        pull('2026-11-15', 3),
        pull('2026-11-20', 5, 'standard')
    ];
    const draws = preparePoolDraws(records, 5, record => record.name === 'standard');
    const recent = draws.filter(draw => draw.day >= '2026-12-01');
    assert.equal(recent[0].interval, 1);
    assert.equal(recent[0].featuredInterval, 3);
    assert.equal(draws.at(-1).interval, null);
});

test('validates custom ranges and fills empty days without excluding their boundaries', () => {
    assert.equal(gachaDateRange('custom', '2026-12-08', '2026-12-01').valid, false);
    assert.equal(gachaDateRange('custom', '2026-12-08', '2026-12-08').valid, true);
    assert.equal(gachaDateRange('30').start, '2026-11-09');

    const draws = preparePoolDraws([pull('2026-12-08', 3), pull('2026-12-06', 3)], 5);
    const trend = makeDrawTrend(draws, '2026-12-06', '2026-12-08');
    assert.deepEqual(Array.from(trend.labels), ['2026-12-06', '2026-12-07', '2026-12-08']);
    assert.deepEqual(Array.from(trend.values), [1, 0, 1]);
});

test('groups long ranges by month and keeps months without pulls visible', () => {
    const draws = preparePoolDraws([pull('2026-12-08', 3), pull('2026-09-27', 5)], 5);
    const trend = makeDrawTrend(draws, '2026-09-20', '2026-12-08');
    assert.deepEqual(Array.from(trend.labels), ['2026-09', '2026-10', '2026-11', '2026-12']);
    assert.deepEqual(Array.from(trend.values), [1, 0, 0, 1]);
});

test('only non-guaranteed attempts contribute to the featured win rate', () => {
    const records = [
        pull('2026-12-08', 5, 'featured'),
        pull('2026-12-06', 5, 'featured'),
        pull('2026-12-04', 5, 'standard'),
        pull('2026-12-02', 5, 'featured')
    ];
    const draws = preparePoolDraws(records, 5, record => record.name === 'standard');
    const stats = summarizeGachaDraws(draws, 5);
    assert.equal(stats.chances, 2);
    assert.equal(stats.wins, 1);
    assert.equal(stats.average, 1);
    assert.equal(stats.averageFeatured, 4 / 3);
    assert.equal(stats.featuredIntervals.length, 2);
    assert.equal(stats.featuredCount, 3);
    const recent = summarizeGachaDraws(draws.slice(0, 2), 5);
    assert.equal(recent.chances, 1);
    assert.equal(recent.wins, 1);
});

test('average top-rarity pulls stop at the newest top-rarity result and ignore the trailing pulls', () => {
    const records = [
        pull('2026-12-09', 3), pull('2026-12-08', 3),
        pull('2026-12-07', 5), pull('2026-12-06', 3),
        pull('2026-12-05', 3), pull('2026-12-04', 5),
        pull('2026-12-03', 3)
    ];
    const draws = preparePoolDraws(records, 5);
    const stats = summarizeGachaDraws(draws, 5);
    assert.equal(stats.top.length, 2);
    assert.equal(stats.counted, 5);
    assert.equal(stats.average, 2.5);
    const onlyTrailing = summarizeGachaDraws(draws.slice(0, 2), 5);
    assert.equal(onlyTrailing.top.length, 0);
    assert.equal(onlyTrailing.average, null);
});

test('Silver UP records use the same complete interval average as other featured pools', () => {
    const records = [
        { timestamp: '2026-12-08 10:00:00', quality_level: 5, is_up: 1, name: 'UP' },
        { timestamp: '2026-12-07 10:00:00', quality_level: 5, is_up: 0, name: 'off' },
        { timestamp: '2026-12-06 10:00:00', quality_level: 5, is_up: 1, name: 'UP' },
        { timestamp: '2026-12-05 10:00:00', quality_level: 3, is_up: 0 }
    ];
    const draws = preparePoolDraws(records, 5, record => record.is_up ? false : undefined);
    const stats = summarizeGachaDraws(draws, 5);
    assert.equal(stats.averageFeatured, 2);
    assert.equal(stats.average, 4 / 3);
    const firstUpRecords = [
        { timestamp: '2026-12-08 10:00:00', quality_level: 5, is_up: 1, name: 'UP' },
        { timestamp: '2026-12-07 10:00:00', quality_level: 3, is_up: 0 },
        { timestamp: '2026-12-06 10:00:00', quality_level: 3, is_up: 0 }
    ];
    const firstUp = summarizeGachaDraws(
        preparePoolDraws(firstUpRecords, 5, record => record.is_up ? false : undefined), 5);
    assert.equal(firstUp.featuredCount, 1);
    assert.equal(firstUp.averageFeatured, 3);
    const trailingAfterUp = firstUpRecords.concat([
        { timestamp: '2026-12-09 10:00:00', quality_level: 3, is_up: 0 }
    ]);
    assert.equal(summarizeGachaDraws(
        preparePoolDraws(trailingAfterUp, 5, record => record.is_up ? false : undefined), 5).averageFeatured, 3);
});

test('silver and other pool ratings only use the shared twelve titles', () => {
    const { getPoolRating, ratingArt } = vm.runInNewContext(script + '\n({getPoolRating,ratingArt})');
    const ratings = new Set();
    for (let n = 1; n <= 180; n++) {
        ratings.add(getPoolRating({ average:n }, 'silver'));
        ratings.add(getPoolRating({ average:n, averageFeatured:n }, 'silver'));
    }
    assert.equal(ratings.size, 12);
    assert.deepEqual(ratings, new Set(Object.keys(ratingArt)));
    assert.equal(getPoolRating({average:null}, 'silver'), '');
    for (const old of ['欧','正常','非']) assert.ok(!ratings.has(old));
});

test('pool ratings follow each banner expected pulls and Silver pity caps', () => {
    const { getPoolRating } = vm.runInNewContext(script + '\n({getPoolRating})');
    assert.equal(getPoolRating({ average: 60, averageFeatured: 90 }, 'silver', '限时剧目'), '绝世非酋');
    assert.equal(getPoolRating({ average: 80, averageFeatured: 95 }, 'silver', '限时剧目'), '万里挑一非酋');
    assert.equal(getPoolRating({ average: 80, averageFeatured: 96 }, 'silver', '限时剧目'), '万里挑一绝世非酋');
    assert.equal(getPoolRating({ average: 70, averageFeatured: 75 }, 'silver', '限时独白'), '万里挑一非酋');
    assert.equal(getPoolRating({ average: 80, averageFeatured: 76 }, 'silver', '限时独白'), '万里挑一绝世非酋');
    // 同为原神卡池，武器池的期望比角色池低，阈值也跟着降低。
    assert.equal(getPoolRating({ average: 100, averageFeatured: 100 }, 'genshin', '角色活动祈愿'), '薛定谔的非酋');
    assert.equal(getPoolRating({ average: 100, averageFeatured: 100 }, 'genshin', '武器活动祈愿'), '万里挑一非酋');
    assert.equal(getPoolRating({ average: 50 }, 'miliastra', '常驻颂愿'), '尊贵欧皇');
});

test('silver personalization uses complete target intervals, preserves 100/80 pity and ignores non-UP resets', () => {
    const { personalTopDropRates, gachaPityRules, nextTopDrop } = require('../src/js/gameTools/gachaOdds');
    for (const [pool, limit, limited] of [['限时剧目',100,true],['限时独白',80,true],['固定剧目',80,false],['固定独白',80,false]]) {
        const rule = gachaPityRules.silver[pool];
        const records = Array.from({ length:601 }, (_,i)=>({
            timestamp:String(1000-i), quality_level:i%30===0 ? 5 : 3, is_up:i%60===0
        }));
        const draws = preparePoolDraws(records, 5, row => row.is_up ? false : undefined);
        assert.equal(personalTopDropRates(rule,draws.slice(0,600),5,limited),null);
        const personal = personalTopDropRates(rule,draws,5,limited);
        assert.equal(personal.cycles,limited ? 10 : 20);
        assert.ok(personal.rates[limited ? 60 : 30] > rule.base);
        if (limited) assert.ok(personal.rates[30] < rule.base);
        assert.equal(nextTopDrop(rule,limit-1,personal.rates).nextPull,1);
    }
});
