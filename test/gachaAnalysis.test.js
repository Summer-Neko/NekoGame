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
    assert.equal(stats.averageFeatured, 1.5);
    const recent = summarizeGachaDraws(draws.slice(0, 2), 5);
    assert.equal(recent.chances, 1);
    assert.equal(recent.wins, 1);
});
