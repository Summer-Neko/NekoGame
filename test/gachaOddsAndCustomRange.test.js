const assert = require('node:assert/strict');
const test = require('node:test');
const { nextTopDrop, gachaPityRules } = require('../src/js/gameTools/gachaOdds');
const { resolveActivityRange } = require('../src/app/pagesIpc/gameActivity');

test('pity forecasts are conditional on existing pulls and exhaust the hard guarantee', () => {
    const rule = gachaPityRules.genshin['角色活动祈愿'];
    const baseline = nextTopDrop(rule, 0);
    const nearPity = nextTopDrop(rule, 73);
    assert.equal(baseline.remaining, 90);
    assert.ok(Math.abs(baseline.nextTen - (1 - .994 ** 10)) < 1e-12);
    assert.ok(nearPity.nextTen > .9);
    assert.ok(Math.abs(nearPity.entries.reduce((sum, [, value]) => sum + value, 0) - 1) < 1e-12);
    assert.deepEqual(nextTopDrop(rule, 89), {
        entries: [['第 1 抽', 1]], remaining: 1, median: 1, nextTen: 1
    });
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
