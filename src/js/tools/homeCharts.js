function renderHomeCharts(root, { weekly, monthly, byGame, total }) {
    const byId = id => root.querySelector('#' + id);
    const charts = NekoCharts;
    const TOP_GAMES = 7;
    const weeklyDates = byId('weekly-range').value === 'week' ? new Set(charts.dates(7)) : null;
    const weeklyTotals = new Map();
    for (const row of weekly) {
        if (!weeklyDates || weeklyDates.has(row.date)) {
            weeklyTotals.set(row.game_name, (weeklyTotals.get(row.game_name) || 0) + Number(row.total_time) / 3600);
        }
    }
    charts.bars(byId('weekly-game-time-chart'), weeklyTotals);

    const monthlyMode = byId('monthly-range').value === 'six_months';
    const trend = charts.dates(monthlyMode ? 6 : 30, monthlyMode);
    charts.line(byId('monthly-trend-chart'), trend, [{
        name: '游戏时长', values: hoursByPeriod(monthly, trend)
    }], { average: true });

    const byMonth = byId('half-year-range').value === 'monthly';
    const periods = charts.dates(byMonth ? 6 : 30, byMonth);
    const games = new Map();
    const first = periods[0];
    const last = periods.at(-1);
    for (const row of byGame) {
        const period = row.date.slice(0, first.length);
        if (period < first || period > last) continue;
        if (!games.has(row.game_name)) games.set(row.game_name, { rows: [], seconds: 0 });
        const game = games.get(row.game_name);
        game.rows.push(row);
        game.seconds += Number(row.total_time) || 0;
    }
    const rankedGames = [...games].filter(([, game]) => game.seconds > 0)
        .sort((a, b) => b[1].seconds - a[1].seconds);
    const datasets = rankedGames.slice(0, TOP_GAMES)
        .map(([name, { rows }]) => ({ name, values: hoursByPeriod(rows, periods) }));
    const remaining = rankedGames.slice(TOP_GAMES);
    if (remaining.length) {
        const otherValues = periods.map(() => 0);
        for (const [, { rows }] of remaining) {
            const values = hoursByPeriod(rows, periods);
            for (let index = 0; index < otherValues.length; index++) otherValues[index] += values[index];
        }
        datasets.push({ name: '其他', values: otherValues, color: charts.palette[TOP_GAMES] });
    }
    charts.line(byId('half-year-distribution-chart'), periods, datasets);

    const entries = total.map(row => [row.game_name, Number(row.total_time) / 3600])
        .filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
    const donutEntries = entries.length > TOP_GAMES
        ? [...entries.slice(0, TOP_GAMES),
            ['其他', entries.slice(TOP_GAMES).reduce((sum, [, value]) => sum + value, 0)]]
        : entries;
    charts.donut(byId('total-time-distribution-chart'), donutEntries, {
        label: '记录总时长',
        colors: charts.palette
    });
}

function hoursByPeriod(rows, periods) {
    const totals = new Map(periods.map(period => [period, 0]));
    for (const row of rows) {
        const period = row.date.slice(0, periods[0].length);
        if (totals.has(period)) totals.set(period, totals.get(period) + (Number(row.total_time) || 0) / 3600);
    }
    return [...totals.values()];
}
