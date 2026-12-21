const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/js/tools/homeCharts.js'), 'utf8');
const palette = ['#a', '#b', '#c', '#d', '#e', '#f', '#g', '#h'];

function renderHome(byGame, total) {
    const elements = new Map([
        ['weekly-range', { value: '2weeks' }],
        ['monthly-range', { value: '30' }],
        ['half-year-range', { value: 'daily' }],
        ['weekly-game-time-chart', { id: 'weekly-game-time-chart' }],
        ['monthly-trend-chart', { id: 'monthly-trend-chart' }],
        ['half-year-distribution-chart', { id: 'half-year-distribution-chart' }],
        ['total-time-distribution-chart', { id: 'total-time-distribution-chart' }]
    ]);
    const calls = { bars: [], line: [], donut: [] };
    const NekoCharts = {
        palette,
        dates: (count, months) => Array.from({ length: count }, (_, index) =>
            months ? `2026-${String(index + 1).padStart(2, '0')}`
                : `2026-12-${String(index + 1).padStart(2, '0')}`),
        bars: (el, entries) => calls.bars.push({ el, entries }),
        line: (el, labels, datasets, options) => calls.line.push({ el, labels, datasets, options }),
        donut: (el, entries, options) => calls.donut.push({ el, entries, options })
    };
    const context = vm.createContext({ NekoCharts });
    vm.runInContext(source + '\nthis.renderHomeCharts = renderHomeCharts;', context);
    const root = { querySelector: selector => elements.get(selector.slice(1)) };
    context.renderHomeCharts(root, { weekly: [], monthly: [], byGame, total });
    return calls;
}

test('home overview limits charts to seven ranked games and aggregates the rest as Other', () => {
    const byGame = [];
    const total = [];
    for (let rank = 1; rank <= 10; rank++) {
        byGame.push({ game_name: `游戏${rank}`, date: '2026-12-01', total_time: rank * 3600 });
        total.push({ game_name: `游戏${rank}`, total_time: rank * 3600 });
    }
    const calls = renderHome(byGame, total);
    const trend = calls.line.find(call => call.el.id === 'half-year-distribution-chart');
    assert.deepEqual(Array.from(trend.datasets, item => item.name).slice(0, 7),
        ['游戏10', '游戏9', '游戏8', '游戏7', '游戏6', '游戏5', '游戏4']);
    assert.equal(trend.datasets.length, 8);
    assert.equal(trend.datasets[7].name, '其他');
    assert.equal(trend.datasets[7].color, palette[7]);
    assert.equal(trend.datasets[7].values.reduce((sum, value) => sum + value, 0), 6);
    const donut = calls.donut[0];
    assert.equal(donut.entries.length, 8);
    assert.deepEqual(Array.from(donut.entries[7]), ['其他', 6]);
    assert.deepEqual(Array.from(donut.options.colors), palette);
});

test('home overview does not create an Other bucket for seven or fewer games', () => {
    const byGame = Array.from({ length: 7 }, (_, index) => ({
        game_name: `G${index + 1}`, date: '2026-12-01', total_time: (index + 1) * 3600
    }));
    const calls = renderHome(byGame, byGame);
    const trend = calls.line.find(call => call.el.id === 'half-year-distribution-chart');
    assert.deepEqual(Array.from(trend.datasets, item => item.name),
        ['G7', 'G6', 'G5', 'G4', 'G3', 'G2', 'G1']);
    assert.equal(calls.donut[0].entries.length, 7);
    assert.deepEqual(Array.from(calls.donut[0].options.colors), palette);
});
