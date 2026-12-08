const gachaPoolOrder = {
    wuWa: ['角色活动唤取', '武器活动唤取', '角色联动唤取', '武器联动唤取', '角色新旅唤取', '武器新旅唤取', '角色常驻唤取', '武器常驻唤取', '新手唤取', '新手自选唤取', '感恩定向唤取'],
    genshin: ['角色活动祈愿', '武器活动祈愿', '常驻祈愿', '集录祈愿', '新手祈愿'],
    starRail: ['角色活动跃迁', '光锥活动跃迁', '角色联动跃迁', '光锥联动跃迁', '常驻跃迁', '新手跃迁'],
    zzz: ['独家频段', '音擎频段', '独家重映', '音擎回响', '常驻频段', '邦布频段'],
    miliastra: ['常驻颂愿', '活动颂愿']
};

function poolRankLevels(game, name) {
    if (game === 'zzz') return [[4, 'S'], [3, 'A'], [2, 'B']];
    if (game === 'miliastra' && name === '常驻颂愿') return [[4, '四星'], [3, '三星'], [2, '二星']];
    return [[5, '五星'], [4, '四星'], [3, '三星']];
}

function readGachaDay(record) {
    return String(record.timestamp || record.time || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0];
}

function preparePoolDraws(records, topRank, classify, randomFeatured = true) {
    const ordered = [...records].sort((a, b) => String(b.timestamp || b.time || '').localeCompare(String(a.timestamp || a.time || '')));
    const olderByRank = new Map();
    let previousFeatured = null;
    const metadata = ordered.map((record, index) => ({
        record, index, day: readGachaDay(record), rank: Number(record.quality_level)
    }));
    for (let i = metadata.length - 1; i >= 0; i--) {
        const draw = metadata[i];
        const previous = olderByRank.get(draw.rank);
        draw.interval = previous ? previous.index - i : null;
        if (draw.rank === topRank) {
            draw.isStandard = classify?.(draw.record);
            draw.isChance = randomFeatured && previous?.isStandard === false && typeof draw.isStandard === 'boolean';
            if (draw.isStandard === false) {
                draw.featuredInterval = previousFeatured ? previousFeatured.index - i : null;
                previousFeatured = draw;
            }
        }
        olderByRank.set(draw.rank, draw);
    }
    return metadata;
}

function intervalMean(values) {
    return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function getPoolRating({ average, averageFeatured: featured }, game) {
    if (average == null) return '';
    const ranks = ['万里挑一至尊欧皇', '万里挑一欧皇', '尊贵欧皇', '薛定谔的欧皇',
        '欧非守恒', '薛定谔的非酋', '绝世非酋', '万里挑一非酋', '万里挑一绝世非酋'];
    if (featured != null) {
        const thresholds = [20, 35, 45, 55, 75, 85, 95, 115, 125, 135, Infinity];
        const words = ['万里挑一至臻欧皇', ranks[0], ranks[1], '至臻欧皇', '至尊欧皇', ...ranks.slice(3)];
        return words[thresholds.findIndex(value => featured <= value)];
    }
    const thresholds = game === 'miliastra'
        ? [15, 30, 45, 53, 60, 63, 66, 68, Infinity]
        : [15, 30, 55, 60, 68, 71, 73, 75, Infinity];
    return ranks[thresholds.findIndex(value => average <= value)];
}

function gachaDateRange(preset, start, end) {
    if (preset === 'custom') return { start, end, valid: (!start || !end || start <= end) };
    if (preset === 'all') return { valid: true };
    const dates = NekoCharts.dates(Number(preset));
    return { start: dates[0], end: dates.at(-1), valid: true };
}

function makeDrawTrend(draws, start, end) {
    const days = draws.map(draw => draw.day).filter(Boolean);
    if (!days.length) return { labels: [], values: [] };
    const first = start || days.at(-1);
    const last = end || days[0];
    const from = new Date(first + 'T00:00:00Z');
    const to = new Date(last + 'T00:00:00Z');
    const daily = (to - from) / 86400000 <= 60;
    if (!daily) from.setUTCDate(1);
    const totals = new Map();
    for (const day of days) {
        const key = daily ? day : day.slice(0, 7);
        totals.set(key, (totals.get(key) || 0) + 1);
    }
    const periodCount = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth() + 1;
    if (!daily && periodCount > 120) {
        const labels = [...totals.keys()].sort();
        return { labels, values: labels.map(label => totals.get(label)), daily };
    }
    const labels = [];
    while (from <= to) {
        labels.push(from.toISOString().slice(0, daily ? 10 : 7));
        if (daily) from.setUTCDate(from.getUTCDate() + 1);
        else from.setUTCMonth(from.getUTCMonth() + 1);
    }
    return { labels, values: labels.map(label => totals.get(label) || 0), daily };
}

function gachaFormatAverage(value) {
    return value == null ? '—' : value.toFixed(2);
}

function summarizeGachaDraws(draws, topRank) {
    const top = draws.filter(draw => draw.rank === topRank);
    const intervals = top.map(draw => draw.interval).filter(value => value != null);
    const featuredIntervals = top.map(draw => draw.featuredInterval).filter(value => value != null);
    const chanceDraws = top.filter(draw => draw.isChance);
    const wins = chanceDraws.filter(draw => draw.isStandard === false).length;
    return {
        top, intervals,
        average: intervalMean(intervals),
        averageFeatured: intervalMean(featuredIntervals),
        wins,
        chances: chanceDraws.length
    };
}

function createGachaHistory(panel, card) {
    const history = panel.querySelector('.pool-history');
    const rows = history.querySelector('.pool-history-rows');
    const status = history.querySelector('.pool-history-status');
    const options = [...history.querySelectorAll('[data-history]')];
    const batchSize = 24;
    let records = [];
    let rendered = 0;

    function makeRow(draw) {
        const row = document.createElement('details');
        row.className = 'pool-history-row';
        const header = document.createElement('summary');
        const rank = document.createElement('span');
        rank.className = 'pool-history-rank';
        const index = card.levels.findIndex(([level]) => draw.rank === level);
        rank.textContent = card.levels[index]?.[1] || (draw.rank ? draw.rank + ' 星' : '—');
        rank.style.color = NekoCharts.ranks[index] || 'inherit';
        const name = document.createElement('strong');
        name.className = 'pool-history-name';
        name.textContent = draw.record.name || '未知物品';
        if (index === 0) name.style.color = NekoCharts.ranks[0];

        const result = document.createElement('span');
        result.className = 'pool-history-result';
        if (draw.isStandard) {
            const badge = document.createElement('span');
            badge.className = 'pool-off-banner';
            badge.textContent = '歪';
            badge.title = '按常驻名单判断';
            result.append(badge);
        }
        if (index <= 1 && index >= 0 && draw.interval != null) {
            const count = document.createElement('strong');
            count.className = 'pool-gap';
            count.dataset.luck = draw.interval <= (index === 0 ? 35 : 4) ? 'early' : draw.interval >= (index === 0 ? 66 : 8) ? 'late' : 'normal';
            count.textContent = draw.interval + ' 抽';
            result.append(count);
        }
        header.append(rank, name, result);
        const details = document.createElement('div');
        details.className = 'pool-record-detail';
        const date = draw.record.timestamp || draw.record.time || '—';
        const type = draw.record.item_type || '';
        details.textContent = [date, type, draw.interval != null && index <= 1 ? '距上次同稀有度 ' + draw.interval + ' 抽' : ''].filter(Boolean).join(' · ');
        row.append(header, details);
        return row;
    }

    function loadNext() {
        const batch = records.slice(rendered, rendered + batchSize);
        if (!batch.length) return;
        rows.append(...batch.map(makeRow));
        rendered += batch.length;
        status.textContent = rendered < records.length ? '向下滚动查看更多' : '已显示全部 ' + records.length.toLocaleString('zh-CN') + ' 条';
    }

    function selectMode() {
        records = card.mode === 'top' ? card.stats.top : card.filtered;
        rendered = 0;
        rows.replaceChildren();
        rows.scrollTop = 0;
        options.forEach(option => option.setAttribute('aria-pressed', String(option.dataset.history === card.mode)));
        status.textContent = records.length ? '' : '这段时间没有抽卡记录';
        loadNext();
    }
    rows.addEventListener('scroll', () => {
        if (rows.scrollTop + rows.clientHeight >= rows.scrollHeight - 72) loadNext();
    }, { passive: true });
    options.forEach(option => option.onclick = () => {
        card.mode = option.dataset.history;
        selectMode();
    });
    selectMode();
}

function createGachaAnalysis(root, signal, game) {
    const container = root.querySelector('#record-display');
    const wrapper = container.parentElement;
    const titles = {
        wuWa: '鸣潮', genshin: '原神', starRail: '崩坏：星穹铁道', zzz: '绝区零', miliastra: '千星奇域'
    };
    const heading = document.createElement('h1');
    heading.className = 'gacha-game-title';
    heading.textContent = titles[game];
    root.querySelector('.tool-header').prepend(heading);
    const controls = document.createElement('div');
    controls.className = 'analysis-filters';
    controls.innerHTML = `
        <div class="analysis-filters-main">
            <label for="gacha-range">时间范围</label>
            <select id="gacha-range">
                <option value="all">全部记录</option><option value="30">近 30 天</option>
                <option value="90">近 90 天</option><option value="180">近 180 天</option>
                <option value="custom">自定义日期</option>
            </select>
            <div class="analysis-dates" hidden>
                <input aria-label="开始日期" type="date">
                <span>至</span>
                <input aria-label="结束日期" type="date">
            </div>
            <p class="analysis-range-error" role="alert" hidden>结束日期须晚于或等于开始日期。</p>
        </div>
        <output class="analysis-draw-total" aria-live="polite"></output>
    `;
    wrapper.before(controls);
    mountSelects(controls, signal);
    const rangeSelect = controls.querySelector('select');
    const dates = controls.querySelector('.analysis-dates');
    const [startDate, endDate] = dates.querySelectorAll('input');
    const summary = controls.querySelector('output');
    const rangeError = controls.querySelector('.analysis-range-error');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const activeAnimations = new Map();
    let cards = [];
    let expanded = null;
    let range = { valid: true };

    function filterDraws(draws) {
        if (!range.start && !range.end) return draws;
        return draws.filter(({ day }) => day && (!range.start || day >= range.start) && (!range.end || day <= range.end));
    }

    function updateRange() {
        dates.hidden = rangeSelect.value !== 'custom';
        const next = gachaDateRange(rangeSelect.value, startDate.value, endDate.value);
        rangeError.hidden = next.valid;
        if (next.valid) range = next;
        let sum = 0;
        cards.forEach(card => {
            card.filtered = filterDraws(card.draws);
            card.stats = summarizeGachaDraws(card.filtered, card.topRank);
            sum += card.filtered.length;
            updateSummary(card);
        });
        summary.textContent = cards.length ? sum.toLocaleString('zh-CN') + ' 抽' : '';
        if (expanded) renderExpanded(expanded);
    }
    controls.addEventListener('change', updateRange);

    function setRecords(records, commonItems) {
        const restore = expanded && { name: expanded.name, insight: expanded.insight, mode: expanded.mode };
        expanded = null;
        activeAnimations.forEach(animation => animation.cancel());
        activeAnimations.clear();
        NekoCharts.disposeWithin(container);
        container.replaceChildren();
        const pools = new Map();
        for (const record of records) {
            const name = record.card_pool_type || '其他卡池';
            if (!pools.has(name)) pools.set(name, []);
            pools.get(name).push(record);
        }
        const names = [...new Set([...gachaPoolOrder[game], ...pools.keys()])].filter(name => pools.has(name));
        cards = names.map((name, index) => createCard(name, pools.get(name), commonItems, index));
        if (cards.length) {
            container.append(...cards.map(card => card.element));
        } else {
            const empty = document.createElement('p');
            empty.className = 'analysis-empty';
            empty.textContent = '暂无抽卡记录。打开游戏内的记录页面后，点击刷新数据。';
            container.append(empty);
        }
        updateRange();
        if (restore) {
            const previous = cards.find(card => card.name === restore.name);
            if (previous) {
                previous.insight = restore.insight;
                previous.mode = restore.mode;
                toggle(previous, false);
            }
        }
    }

    function createCard(name, records, commonItems, index) {
        const levels = poolRankLevels(game, name);
        const topRank = levels[0][0];
        const featured = gachaFeaturedRules[game]?.[name];
        const classify = featured?.chance === 1 ? () => false
            : featured && name !== '集录祈愿' && commonItems.length
                ? record => isCommonItem(record.name, record.timestamp || record.time, commonItems) : null;
        const draws = preparePoolDraws(records, topRank, classify, featured?.chance !== 1);
        const element = document.createElement('article');
        element.className = 'card-pool analysis-pool';
        const panelId = game + '-pool-' + index;
        element.innerHTML = `
            <div class="pool-header">
                <button class="pool-open" type="button" aria-expanded="false" aria-controls="${panelId}">
                    <span class="card-title"></span><span class="pool-total"></span><span class="pool-chevron" aria-hidden="true"></span>
                </button>
            </div>
            <div class="pool-summary">
                <div class="pool-avg pool-avg--top" title="按当前时间范围内的完整出货间隔计算">
                    <span class="pool-avg-label"></span><strong></strong>
                </div>
                <div class="pool-avg pool-avg--featured" title="按常驻名单推算，使用完整的 UP 出货间隔">
                    <span>平均 UP</span><strong></strong>
                </div>
            </div>
            <p class="pool-progress-text"></p>
            <div class="pool-expansion" id="${panelId}" hidden></div>
        `;
        element.querySelector('.card-title').textContent = name;
        const button = element.querySelector('.pool-open');
        const card = { name, element, button, levels, topRank, draws, featured, panel: element.querySelector('.pool-expansion'), mode: 'top', insight: 'score' };
        element.addEventListener('click', event => {
            if (event.target.closest('.pool-open') || !event.target.closest('button, .pool-expansion, a, input, select')) toggle(card);
        });
        return card;
    }

    function updateSummary(card) {
        const { draws, element, levels, filtered, stats } = card;
        element.querySelector('.pool-total').textContent = filtered.length.toLocaleString('zh-CN') + ' 抽';
        element.querySelector('.pool-avg-label').textContent = '平均' + levels[0][1];
        element.querySelector('.pool-avg--top strong').textContent = gachaFormatAverage(stats.average);
        element.querySelector('.pool-avg--featured strong').textContent = gachaFormatAverage(stats.averageFeatured);
        const waits = levels.slice(0, 2).map(([rank, label]) => {
            const index = draws.findIndex(draw => draw.rank === rank);
            return index >= 0 ? '距上次' + label + ' ' + index + ' 抽' : label + '尚未出现';
        });
        if (card.featured) {
            const index = draws.findIndex(draw => draw.rank === card.topRank && draw.isStandard === false);
            waits.unshift(index >= 0 ? `距上次 UP ${index} 抽` : '距上次 UP —');
        }
        element.querySelector('.pool-progress-text').textContent = waits.join(' · ');
    }

    function toggle(card, animate = !reducedMotion.matches) {
        const before = new Map();
        if (animate) cards.forEach(({ element }) => {
            if (element.getClientRects().length) before.set(element, element.getBoundingClientRect());
        });
        activeAnimations.forEach(animation => animation.cancel());
        activeAnimations.clear();
        const wasExpanded = expanded === card;
        if (expanded) {
            expanded.element.classList.remove('is-expanded');
            expanded.button.setAttribute('aria-expanded', 'false');
            expanded.panel.hidden = true;
            NekoCharts.disposeWithin(expanded.panel);
            expanded.panel.replaceChildren();
        }
        expanded = wasExpanded ? null : card;
        if (expanded) {
            card.element.classList.add('is-expanded');
            card.button.setAttribute('aria-expanded', 'true');
            card.panel.hidden = false;
            renderExpanded(card);
        }
        if (!animate) return;
        cards.forEach(({ element }) => {
            const first = before.get(element);
            if (!first?.width || !element.getClientRects().length) return;
            const last = element.getBoundingClientRect();
            const x = first.left - last.left;
            const y = first.top - last.top;
            if (!x && !y && first.width === last.width && first.height === last.height) return;
            // Only the active card scales; neighboring cards slide with the grid.
            const scale = element === card.element ? Math.min(1.14, Math.max(.82, first.width / last.width)) : 1;
            const animation = element.animate([
                { transform: `translate(${x}px, ${y}px) scale(${scale})` },
                { transform: 'none' }
            ], { duration: 280, easing: 'cubic-bezier(.2,.75,.25,1)' });
            activeAnimations.set(element, animation);
            animation.onfinish = () => activeAnimations.delete(element);
        });
        if (expanded) card.panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: 'ease-out' });
    }

    function renderExpanded(card) {
        const { panel, filtered, levels, stats } = card;
        const rating = getPoolRating(card.featured?.chance === 1 ? { ...stats, averageFeatured: null } : stats, game);
        NekoCharts.disposeWithin(panel);
        panel.innerHTML = `
            <section class="pool-analytics" aria-label="卡池分析">
                <div class="pool-analysis-tabs">
                    <button type="button" data-insight="score">手气评分</button>
                    <button type="button" data-insight="trend">抽卡趋势</button>
                    <button type="button" data-insight="odds">出货预估</button>
                </div>
                <div class="pool-insight"></div>
            </section>
            <section class="pool-history" aria-label="抽卡记录">
                <div class="pool-history-header">
                    <h4>抽卡记录</h4>
                    <div class="pool-history-tabs">
                        <button type="button" data-history="top">${levels[0][1]}记录</button>
                        <button type="button" data-history="all">全部记录</button>
                    </div>
                </div>
                <div class="pool-history-rows" tabindex="0" aria-label="滚动查看更多抽卡记录"></div>
                <p class="pool-history-status" role="status"></p>
            </section>
        `;

        const insight = panel.querySelector('.pool-insight');
        const tabs = [...panel.querySelectorAll('[data-insight]')];

        function renderScore() {
            insight.innerHTML = `
                <div class="pool-rating">
                    <div class="pool-rating-head">
                        <span class="pool-rating-period"></span>
                        <strong class="pool-career"></strong>
                    </div>
                    <div class="pool-rating-stats">
                        <div title="按常驻名单估算，排除首条及上次歪后的保底结果">
                            <span>不歪率</span><strong class="pool-win-rate"></strong>
                            <small class="pool-win-sample"></small>
                        </div>
                        <div><span>最欧 / 最非出货</span><strong class="pool-best-worst"></strong></div>
                    </div>
                </div>
                <div class="pool-ring"><div class="chart-surface chart-surface--rating"></div></div>
            `;
            insight.querySelector('.pool-rating-period').textContent = range.start || range.end ? '区间评级' : '生涯评级';
            insight.querySelector('.pool-career').textContent = rating || '手气待揭晓';
            insight.querySelector('.pool-win-rate').textContent = stats.chances ? (stats.wins / stats.chances * 100).toFixed(1) + '%' : '—';
            insight.querySelector('.pool-win-sample').textContent = stats.chances ? stats.wins + ' / ' + stats.chances + ' 次' : '';
            const sorted = [...stats.intervals].sort((a, b) => a - b);
            insight.querySelector('.pool-best-worst').textContent = sorted.length ? sorted[0] + ' / ' + sorted.at(-1) + ' 抽' : '—';

            const entries = levels.map(([rank, label]) => [label, filtered.filter(draw => draw.rank === rank).length]);
            const namedCount = entries.reduce((total, [, value]) => total + value, 0);
            if (namedCount !== filtered.length) entries.push(['其他', filtered.length - namedCount]);
            NekoCharts.donut(insight.querySelector('.chart-surface--rating'), entries, {
                label: '区间抽数', format: count => count.toLocaleString('zh-CN') + ' 抽', colors: NekoCharts.ranks
            });
        }

        function renderTrend() {
            const trend = makeDrawTrend(filtered, range.start, range.end);
            insight.innerHTML = `
                <div class="pool-trend">
                    <h4>${!trend.labels.length ? '抽卡走势' : trend.daily ? '每日抽卡' : '每月抽卡'}</h4>
                    <div class="chart-surface chart-surface--draws"></div>
                </div>
                <div class="pool-streaks">
                    <h4>出货节奏</h4>
                    <div class="pool-buckets"></div>
                </div>
            `;
            NekoCharts.line(insight.querySelector('.chart-surface--draws'), trend.labels, [{ name: '抽数', values: trend.values }],
                { unit: '抽', zoom: trend.labels.length > 35 });

            const buckets = insight.querySelector('.pool-buckets');
            if (!stats.intervals.length) {
                buckets.textContent = '再抽到一次同稀有度，就能统计本区间的出货间隔。';
                return;
            }
            const cutoffs = [20, 40, 60, 80, Infinity];
            const captions = ['1–20 抽', '21–40 抽', '41–60 抽', '61–80 抽', '81+ 抽'];
            const counts = cutoffs.map(() => 0);
            stats.intervals.forEach(interval => counts[cutoffs.findIndex(limit => interval <= limit)]++);
            const peak = Math.max(...counts);
            buckets.replaceChildren(...counts.map((count, index) => {
                const bucket = document.createElement('div');
                bucket.className = 'pool-bucket';
                const name = document.createElement('span');
                name.textContent = captions[index];
                const bar = document.createElement('i');
                bar.style.setProperty('--bucket-fill', count / peak * 100 + '%');
                const value = document.createElement('strong');
                value.textContent = count + ' 次';
                bucket.append(name, bar, value);
                return bucket;
            }));
        }

        function renderOdds() {
            const rule = gachaPityRules[game]?.[card.name];
            const featured = card.featured;
            const recordedPity = card.draws.findIndex(draw => draw.rank === card.topRank);
            const featuredCompleted = featured?.once && card.draws.some(draw => draw.rank === card.topRank && draw.isStandard === false);
            if (!rule || (rule.once && recordedPity >= 0) || featuredCompleted) {
                insight.innerHTML = '<div class="pool-streaks pool-odds-notice"></div>';
                insight.firstElementChild.textContent = rule
                    ? (featuredCompleted ? '这张卡池在取得 UP 后已结束。' : '这张卡池的首个保底已达成，后续不再使用这套保底规则。')
                    : '暂未确认这个卡池适用的保底规则。';
                return;
            }

            const rank = levels[0][1];
            const lastRarity = card.draws[recordedPity];
            const guaranteed = Boolean(featured && !featured.unknown && lastRarity?.isStandard === true);
            const switchRow = (name, label, visible) => `
                <div class="switch-container pool-odds-switch" ${visible ? '' : 'hidden'}>
                    <input id="${panel.id}-${name}" type="checkbox" role="switch" name="${name}" aria-label="${label}">
                    <label for="${panel.id}-${name}" class="switch-label"><span class="switch-button"></span></label>
                    <label for="${panel.id}-${name}">${label}</label>
                </div>`;
            const known = recordedPity >= 0 && recordedPity < rule.hard;
            const inferred = recordedPity === -1 && rule.once && card.draws.length < rule.hard;
            const personal = personalTopDropRates(rule, card.draws, card.topRank);
            const helpId = panel.id + '-odds-help';
            insight.innerHTML = `
                <div class="pool-odds">
                    <div class="pool-rating">
                        <div class="pool-odds-heading">
                            <h4>出货概率</h4>
                            <span class="pool-odds-help">
                                <button type="button" aria-label="出货算法说明" aria-describedby="${helpId}">?</button>
                                <span id="${helpId}" role="tooltip"></span>
                            </span>
                        </div>
                        <div class="pool-odds-metrics" aria-live="polite">
                            <div><span class="pool-odds-next-label"></span><strong class="pool-odds-next"></strong></div>
                            <div><span>未来 10 抽内</span><strong class="pool-odds-ten"></strong></div>
                            <div><span class="pool-odds-expected-label"></span><strong class="pool-odds-expected"></strong></div>
                        </div>
                        <div class="pool-odds-progress">
                            <label for="${panel.id}-pity">已垫抽数</label>
                            <input id="${panel.id}-pity" type="number" min="0" max="${rule.hard - 1}" step="1">
                            <span class="pool-odds-remaining"></span>
                        </div>
                        ${switchRow('featured-odds', '预估 UP 出货', featured)}
                        ${switchRow('personal-odds', '按我的记录微调', personal)}
                        <small class="pool-odds-sample" hidden></small>
                    </div>
                    <div class="pool-ring pool-odds-ring">
                        <h4 class="pool-odds-ring-title"></h4>
                        <div class="chart-surface chart-surface--rating"></div>
                        <div class="pool-odds-ranges" aria-label="未来抽数区间"></div>
                    </div>
                </div>
                <div class="pool-trend pool-odds-curve">
                    <h4>未来出货概率曲线</h4>
                    <div class="chart-surface chart-surface--draws"></div>
                </div>
            `;
            const pityInput = insight.querySelector('input[type="number"]');
            const toggleFeatured = insight.querySelector('input[name="featured-odds"]');
            const togglePersonal = insight.querySelector('input[name="personal-odds"]');
            const sample = insight.querySelector('.pool-odds-sample');
            const next = insight.querySelector('.pool-odds-next');
            const forecast = insight.querySelector('.pool-odds-ten');
            const expected = insight.querySelector('.pool-odds-expected');
            const expectedLabel = insight.querySelector('.pool-odds-expected-label');
            const remaining = insight.querySelector('.pool-odds-remaining');
            const donut = insight.querySelector('.chart-surface--rating');
            const chart = insight.querySelector('.chart-surface--draws');
            const segments = insight.querySelector('.pool-odds-ranges');
            const percent = value => value === 1 ? '100%' : value >= .9995 ? '≈100%' : (value * 100).toFixed(1) + '%';
            const color = [...NekoCharts.ranks, ...NekoCharts.palette.slice(4)];
            pityInput.value = card.oddsPity ?? (known ? recordedPity : inferred ? card.draws.length : '');
            togglePersonal.checked = Boolean(personal && card.personalOdds);
            toggleFeatured.checked = Boolean(featured && card.featuredOdds !== false);
            const source = known ? '默认按最后一次出货后的已导入记录计数。'
                : inferred ? '按新手池已导入记录估算，可手动修正。' : '垫抽记录不完整，请填游戏内抽数。';
            const soft = rule.soft ? `第 ${rule.soft} 抽起采用社区软保底估算。` : '硬保底前按基础概率估算。';

            function updateOdds() {
                const useFeatured = toggleFeatured.checked && featured;
                const personalized = togglePersonal.checked && personal;
                const featuredChance = useFeatured ? (guaranteed ? 1 : featured.chance) : 1;
                const pity = pityInput.valueAsNumber;
                const result = nextTopDrop(rule, pity, personalized?.rates, featuredChance);
                const label = useFeatured ? 'UP' : rank;
                insight.querySelector('.pool-odds-next-label').textContent = '下一抽 ' + label;
                insight.querySelector('.pool-odds-ring-title').textContent = '下一次 ' + label + ' 落点';
                const upNote = useFeatured
                    ? `本次${rank}命中 UP 概率 ${percent(featuredChance)}。${guaranteed ? '按最近一次歪卡计入大保底。' : featured.note || ''}${!guaranteed && !featured.unknown && featuredChance < 1 && lastRarity?.isStandard === undefined ? '缺少可判定的上一条记录，按未触发大保底估算。' : ''}`
                    : '';
                insight.querySelector('[role="tooltip"]').textContent =
                    `${source}基础概率 ${percent(rule.base)}，第 ${rule.hard} 抽硬保底。${soft}${upNote}单抽曲线假定此前还未取得目标，累计曲线表示截至该抽至少取得一次。圆环中心显示累计达到 50% 的抽数；期望是按首次出货分布计算的平均抽数。超过 ${personalOddsThreshold} 抽后可按历史间隔微调；虚线为原模型。`;
                sample.hidden = !personalized;
                sample.textContent = personalized ? `${personal.cycles} 个完整出货间隔 · 保留游戏硬保底` : '';
                segments.replaceChildren();
                next.textContent = result ? percent(result.nextPull) : '—';
                forecast.textContent = result ? percent(result.nextTen) : '—';
                expectedLabel.textContent = label + '期望';
                expected.textContent = result ? `还需 ${result.expected.toFixed(1)} 抽` : '—';
                remaining.textContent = result
                    ? (useFeatured ? `最迟 ${result.remaining} 抽出 UP` : `距硬保底 ${result.remaining} 抽`) : '';
                NekoCharts.donut(donut, result?.entries || [], {
                    centerText: result ? `${result.median} 抽内` : '',
                    label: '累计达到 50%', format: percent, share: true, colors: color, legendVisible: false
                });
                result?.entries.forEach(([name, probability], index) => {
                    const segment = document.createElement('span');
                    segment.style.setProperty('--odds-color', color[index]);
                    segment.title = name + ' · ' + percent(probability);
                    segment.textContent = name.replace(' 抽', '') + ' · ' + percent(probability);
                    segments.append(segment);
                });
                const points = result?.curve || [];
                const series = [
                    { name: '当抽出货', values: points.map(point => point.chance * 100), color: color[0] },
                    { name: '累计至少一个 ' + label, values: points.map(point => point.cumulative * 100), color: color[2] }
                ];
                if (personalized && result) {
                    const base = nextTopDrop(rule, pity, undefined, featuredChance).curve;
                    series.push(
                        { name: '原模型 · 当抽', values: base.map(point => point.chance * 100), color: color[0], dashed: true },
                        { name: '原模型 · 累计', values: base.map(point => point.cumulative * 100), color: color[2], dashed: true }
                    );
                }
                NekoCharts.line(chart, points.map((_, index) => `+${index + 1} 抽`), series, { unit: '%' });
            }

            pityInput.addEventListener('input', () => {
                card.oddsPity = pityInput.value;
                updateOdds();
            });
            toggleFeatured.addEventListener('change', () => {
                card.featuredOdds = toggleFeatured.checked;
                updateOdds();
            });
            togglePersonal.addEventListener('change', () => {
                card.personalOdds = togglePersonal.checked;
                updateOdds();
            });
            updateOdds();
        }

        function showInsight() {
            NekoCharts.disposeWithin(insight);
            tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.insight === card.insight)));
            if (card.insight === 'trend') renderTrend();
            else if (card.insight === 'odds') renderOdds();
            else renderScore();
        }
        tabs.forEach(tab => tab.onclick = () => {
            if (tab.dataset.insight === card.insight) return;
            card.insight = tab.dataset.insight;
            showInsight();
            fadePageIn(insight);
        });
        showInsight();
        createGachaHistory(panel, card);
    }

    signal.addEventListener('abort', () => activeAnimations.forEach(animation => animation.cancel()), { once: true });
    return { setRecords };
}
function createGachaPlayerMenu(root, signal, { uids, lastUid, table, onSelect }) {
    const trigger = root.querySelector('.selected-display');
    const panel = root.querySelector('.player-options');
    const dropdown = mountDropdown(trigger, panel, signal);
    let revision = 0;
    function pick(value) {
        trigger.dataset.value = value || '';
        trigger.textContent = value || '请先刷新数据';
        trigger.setAttribute('aria-label', '玩家 UID · ' + trigger.textContent);
        panel.querySelectorAll('[data-value]').forEach(button => {
            button.setAttribute('aria-checked', String(button.dataset.value === value));
        });
    }

    async function load(defaultUid) {
        const request = ++revision;
        const ids = (await window.electronAPI.invoke(uids)).map(String);
        if (signal.aborted || revision !== request) return;
        const selected = ids.includes(String(defaultUid)) ? String(defaultUid) : ids[0];
        panel.replaceChildren(...ids.map(uid => {
            const row = document.createElement('div');
            row.className = 'dropdown-option-row';
            row.setAttribute('role', 'presentation');
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'dropdown-choice';
            option.dataset.value = uid;
            option.textContent = uid;
            option.setAttribute('role', 'menuitemradio');
            option.onclick = async () => {
                pick(uid);
                dropdown.close(true);
                try {
                    await onSelect(uid);
                } catch (error) {
                    if (!signal.aborted) animationMessage(false, '加载抽卡记录失败：' + error.message);
                }
            };
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'delete-btn';
            remove.textContent = '删除';
            remove.setAttribute('role', 'menuitem');
            remove.setAttribute('aria-label', '删除 UID ' + uid + ' 的记录');
            remove.onclick = async () => {
                if (!window.confirm('确定删除 UID ' + uid + ' 的所有记录吗？')) return;
                dropdown.close(true);
                try {
                    await window.electronAPI.invoke('delete-gacha-records', uid, table);
                    if (signal.aborted) return;
                    const preferred = trigger.dataset.value === uid ? await window.electronAPI.invoke(lastUid) : trigger.dataset.value;
                    await onSelect(await load(preferred));
                    if (!signal.aborted) animationMessage(true, '已删除该 UID 的记录。');
                } catch (error) {
                    if (!signal.aborted) animationMessage(false, '删除失败：' + error.message);
                }
            };
            row.append(option, remove);
            return row;
        }));
        trigger.disabled = !ids.length;
        pick(selected);
        return selected;
    }
    return { load };
}
function mountGachaCommonItems(root, signal, closeMenu, loadRecords) {
    const button = root.querySelector('#menu-common-items');
    const player = root.querySelector('.selected-display');
    const refresh = () => {
        if (player.dataset.value) loadRecords(player.dataset.value).catch(error => {
            if (!signal.aborted) animationMessage(false, '重新读取常驻名单失败：' + error.message);
        });
    };
    button.addEventListener('click', async () => {
        closeMenu();
        window.removeEventListener('focus', refresh);
        window.addEventListener('focus', refresh, { once: true, signal });
        try {
            await window.electronAPI.invoke('open-common-items');
        } catch (error) {
            window.removeEventListener('focus', refresh);
            if (!signal.aborted) animationMessage(false, '打开常驻名单失败：' + error.message);
        }
    });
}
