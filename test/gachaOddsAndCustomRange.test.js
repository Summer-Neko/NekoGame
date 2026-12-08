const assert = require('node:assert/strict');
const test = require('node:test');
const { nextTopDrop, personalTopDropRates, gachaPityRules } = require('../src/js/gameTools/gachaOdds');
const { resolveActivityRange } = require('../src/app/pagesIpc/gameActivity');

test('pity forecasts are conditional on existing pulls and exhaust the hard guarantee', () => {
    const rule = gachaPityRules.genshin['角色活动祈愿'];
    const baseline = nextTopDrop(rule, 0);
    const nearPity = nextTopDrop(rule, 73);
    assert.equal(baseline.remaining, 90);
    assert.ok(Math.abs(baseline.nextTen - (1 - .994 ** 10)) < 1e-12);
    assert.ok(nearPity.nextTen > .9);
    assert.ok(Math.abs(nearPity.entries.reduce((sum, [, value]) => sum + value, 0) - 1) < 1e-12);
    const guarantee = nextTopDrop(rule, 89);
    assert.deepEqual(guarantee.entries, [['第 1 抽', 1]]);
    assert.equal(guarantee.nextTen, 1);
    assert.equal(guarantee.nextPull, 1);
    assert.equal(guarantee.median, 1);
    assert.equal(guarantee.expected, 1);
    assert.equal(nextTopDrop(rule, 90), null);
});

test('custom library ranges are inclusive and reject rollover or future dates', () => {
    const today = '2026-12-08';
    assert.deepEqual(resolveActivityRange({ start: '2024-02-28', end: '2024-03-01' }, today), {
        end: '2024-03-01', period: 3
    });
    assert.throws(() => resolveActivityRange({ start: '2026-02-29', end: today }, today));
    assert.throws(() => resolveActivityRange({ start: today, end: '2026-12-09' }, today));
    assert.throws(() => resolveActivityRange({ start: today, end: '2026-12-07' }, today));
});

test('single-pull odds and cumulative odds differ, and the late ranges are split', () => {
    const character = gachaPityRules.genshin['角色活动祈愿'];
    const weapon = gachaPityRules.genshin['武器活动祈愿'];
    const forecast = nextTopDrop(character, 79);
    assert.equal(forecast.nextPull, .426);
    assert.ok(forecast.nextTen > .9999 && forecast.nextTen < 1);
    assert.equal(forecast.curve.at(-1).cumulative, 1);
    assert.deepEqual(nextTopDrop(character, 0).entries.map(([label]) => label),
        ['1–10 抽', '11–30 抽', '31–50 抽', '51–70 抽', '71–90 抽']);
    assert.deepEqual(nextTopDrop(weapon, 0).entries.slice(-2).map(([label]) => label), ['51–70 抽', '71–80 抽']);
    assert.ok(nextTopDrop(weapon, 78).nextPull < 1);
    assert.equal(nextTopDrop(weapon, 79).nextPull, 1);
});

test('experimental rates require more than 600 records, shrink toward the reference and keep the guarantee', () => {
    const rule = gachaPityRules.genshin['角色活动祈愿'];
    const draws = Array.from({ length: 601 }, (_, index) => ({
        rank: index < 12 ? 5 : 3,
        interval: index === 0 ? 1 : index < 12 ? 55 : 2
    }));
    assert.equal(personalTopDropRates(rule, draws.slice(0, 600), 5), null);
    const personal = personalTopDropRates(rule, draws, 5);
    assert.equal(personal.cycles, 12);
    const forecast = nextTopDrop(rule, 54, personal.rates);
    assert.ok(forecast.nextPull > .006 && forecast.nextPull < .3);
    assert.equal(forecast.curve.at(-1).chance, 1);
    const ratesWithInvalidGuarantee = { ...personal.rates, [rule.hard]: .5 };
    assert.equal(nextTopDrop(rule, 89, ratesWithInvalidGuarantee).nextPull, 1);
});

test('featured forecast accounts for losing once and starting a new guaranteed cycle', () => {
    const rule = { base: .1, hard: 2 };
    const forecast = nextTopDrop(rule, 1, undefined, .5);
    assert.ok(Math.abs(forecast.nextPull - .5) < 1e-12);
    assert.equal(forecast.remaining, 3);
    assert.deepEqual(forecast.curve.map(point => point.firstDrop), [.5, .05, .45]);
    assert.equal(forecast.curve.at(-1).cumulative, 1);
    assert.equal(forecast.median, 1);
    assert.ok(Math.abs(forecast.expected - 1.95) < 1e-12);
    assert.equal(nextTopDrop(rule, 1, undefined, 1).nextPull, 1);
    const event = nextTopDrop(gachaPityRules.genshin['角色活动祈愿'], 70, undefined, .55);
    assert.equal(event.entries[0][0], '1–5 抽');
    assert.ok(Math.abs(event.entries.reduce((sum, [, probability]) => sum + probability, 0) - 1) < 1e-12);
});
