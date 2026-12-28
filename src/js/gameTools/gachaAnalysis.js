const gachaPoolOrder = {
    silver: ['限时剧目', '限时独白', '固定剧目', '固定独白', '首演剧目'],
    wuWa: ['角色活动唤取', '武器活动唤取', '角色联动唤取', '武器联动唤取', '角色新旅唤取', '武器新旅唤取', '角色常驻唤取', '武器常驻唤取', '新手唤取', '新手自选唤取', '感恩定向唤取'],
    genshin: ['角色活动祈愿', '武器活动祈愿', '常驻祈愿', '集录祈愿', '新手祈愿'],
    starRail: ['角色活动跃迁', '光锥活动跃迁', '角色联动跃迁', '光锥联动跃迁', '常驻跃迁', '新手跃迁'],
    zzz: ['独家频段', '音擎频段', '独家重映', '音擎回响', '常驻频段', '邦布频段'],
    miliastra: ['常驻颂愿', '活动颂愿']
};

function dropBuckets(intervals, hard) {
    // Pools without a documented pity rule only show observed intervals.
    const limit = hard || Math.min(100, intervals.reduce((max, n) => Math.max(max, n), 20));
    const counts = Array(Math.ceil(limit / 20)).fill(0);
    const captions = counts.map((_, i) => (i * 20 + 1) + '–' + Math.min((i + 1) * 20, limit) + ' 抽');
    let overflow = 0;
    for (const pulls of intervals) {
        if (pulls > limit) overflow++;
        else if (pulls > 0) counts[Math.floor((pulls - 1) / 20)]++;
    }
    if (overflow) {
        counts.push(overflow);
        captions.push('>' + limit + ' 抽');
    }
    return { counts, captions };
}

function poolRankLevels(game, name) {
    if (game === 'silver') return [[5, '五星'], [4, '四星'], [3, '三星']];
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

const endRating = values => [...values, Infinity];
const ratingRanks = ['万里挑一至尊欧皇', '万里挑一欧皇', '尊贵欧皇', '薛定谔的欧皇',
    '欧非守恒', '薛定谔的非酋', '绝世非酋', '万里挑一非酋', '万里挑一绝世非酋'];
const featuredRatingRanks = ['万里挑一至臻欧皇', ratingRanks[0], ratingRanks[1], '至臻欧皇', '至尊欧皇',
    ...ratingRanks.slice(3)];

// 按各池的平均抽卡期望等比缩放原阈值，取整到 5；白银限时池再按 100 / 80
// 抽硬保底封顶，避免 100 抽内永远拿不到后段“非酋”称号。
const ratingThresholds = {
    featured: {
        genshin: {
            '角色活动祈愿': endRating([20, 35, 45, 55, 75, 85, 95, 115, 125, 135]),
            '武器活动祈愿': endRating([15, 25, 35, 40, 55, 65, 70, 85, 90, 100]),
            '集录祈愿': endRating([20, 35, 45, 55, 80, 90, 100, 120, 130, 140])
        },
        starRail: {
            '角色活动跃迁': endRating([20, 35, 45, 55, 80, 90, 100, 120, 130, 140]),
            '角色联动跃迁': endRating([20, 35, 45, 55, 80, 90, 100, 120, 130, 140]),
            '光锥活动跃迁': endRating([15, 25, 35, 40, 55, 65, 70, 85, 90, 100]),
            '光锥联动跃迁': endRating([15, 25, 35, 40, 55, 65, 70, 85, 90, 100])
        },
        wuWa: {
            '角色活动唤取': endRating([20, 30, 40, 50, 70, 75, 85, 105, 115, 120]),
            '角色联动唤取': endRating([20, 30, 40, 50, 70, 75, 85, 105, 115, 120]),
            '角色新旅唤取': endRating([20, 30, 40, 50, 70, 75, 85, 105, 115, 120])
        },
        zzz: {
            '独家频段': endRating([20, 35, 45, 55, 80, 90, 100, 120, 130, 140]),
            '独家重映': endRating([20, 35, 45, 55, 80, 90, 100, 120, 130, 140]),
            '音擎频段': endRating([15, 25, 30, 40, 50, 60, 65, 80, 85, 95]),
            '音擎回响': endRating([15, 25, 30, 40, 50, 60, 65, 80, 85, 95])
        },
        silver: {
            '限时剧目': endRating([15, 30, 35, 45, 60, 65, 75, 85, 90, 95]),
            '限时独白': endRating([15, 25, 35, 40, 50, 55, 60, 65, 70, 75])
        }
    },
    top: {
        genshin: {
            '角色活动祈愿': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '武器活动祈愿': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '常驻祈愿': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '集录祈愿': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '新手祈愿': endRating([15, 30, 55, 60, 65, 70, 75, 80])
        },
        starRail: {
            '角色活动跃迁': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '光锥活动跃迁': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '角色联动跃迁': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '光锥联动跃迁': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '常驻跃迁': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '新手跃迁': endRating([10, 20, 30, 35, 40, 45, 50, 55])
        },
        wuWa: {
            '角色活动唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '武器活动唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '角色联动唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '武器联动唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '角色新旅唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '武器新旅唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '角色常驻唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '武器常驻唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '新手唤取': endRating([10, 20, 30, 35, 40, 45, 50, 55]),
            '新手自选唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '感恩定向唤取': endRating([15, 25, 45, 50, 55, 60, 65, 70])
        },
        zzz: {
            '独家频段': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '音擎频段': endRating([10, 25, 40, 45, 50, 55, 60, 65]),
            '独家重映': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '音擎回响': endRating([10, 25, 40, 45, 50, 55, 60, 65]),
            '常驻频段': endRating([15, 30, 55, 60, 65, 70, 75, 80]),
            '邦布频段': endRating([10, 25, 40, 45, 50, 55, 60, 65])
        },
        miliastra: {
            '常驻颂愿': endRating([15, 30, 50, 55, 60, 65, 70, 75]),
            '活动颂愿': endRating([15, 30, 50, 55, 60, 65, 70, 75])
        },
        silver: {
            '限时剧目': endRating([15, 35, 65, 70, 75, 80, 85, 90]),
            '限时独白': endRating([15, 30, 60, 65, 70, 75, 80, 85]),
            '固定剧目': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '固定独白': endRating([15, 25, 45, 50, 55, 60, 65, 70]),
            '首演剧目': endRating([10, 20, 30, 35, 40, 45, 50, 55])
        }
    }
};

function getPoolRating({ average, averageFeatured: featured }, game, pool) {
    if (average == null) return '';
    if (featured != null) {
        const thresholds = ratingThresholds.featured[game]?.[pool]
            || ratingThresholds.featured.genshin['角色活动祈愿'];
        return featuredRatingRanks[thresholds.findIndex(value => featured <= value)];
    }
    const thresholds = ratingThresholds.top[game]?.[pool]
        || (game === 'miliastra' ? ratingThresholds.top.miliastra['常驻颂愿'] : ratingThresholds.top.genshin['角色活动祈愿']);
    return ratingRanks[thresholds.findIndex(value => average <= value)];
}

// Each title owns its own emblem and foil colour. All artwork is local SVG.
const ratingArt = {
    '万里挑一至臻欧皇': ['#ffcf58', 'M4 11l6 5 6-12 6 12 6-5-4 13H8z M9 28h14 M16 13l2 4-2 4-2-4z'],
    '万里挑一至尊欧皇': ['#ffc181', 'M5 9l6 7 5-10 5 10 6-7-3 14H8z M9 27h14 M4 5h2m20 0h2'],
    '万里挑一欧皇': ['#ffdf84', 'M16 3l3 9 10 1-8 6 3 10-8-6-8 6 3-10-8-6 10-1z'],
    '至臻欧皇': ['#ffeaa0', 'M3 11l6-6h14l6 6-13 16z M3 11h26 M9 5l7 22 7-22'],
    '至尊欧皇': ['#ffb59c', 'M16 4l9 12-9 12-9-12z M3 8l3 8m23-8-3 8 M16 12v8m-3-4h6'],
    '尊贵欧皇': ['#8de6c7', 'M16 15C0 7 15-4 16 9 23-3 32 12 19 15 34 20 20 32 16 20 7 32-2 17 13 16 0 17 3 4 16 15z M17 20l-5 9'],
    '薛定谔的欧皇': ['#87e7ed', 'M6 14V6l7 4h6l7-4v8a10 11 0 1 1-20 0z M10 16h4m4 0h4m-8 4 2 1 2-1'],
    '欧非守恒': ['#d3b9ff', 'M16 4v23M9 27h14M4 10l12-3 12 3M7 10l-5 9h10zM25 10l-5 9h10zM2 19q5 6 10 0m8 0q5 6 10 0'],
    '薛定谔的非酋': ['#a3caff', 'M6 14V6l7 4h6l7-4v8a10 11 0 1 1-20 0z M10 15l4 2m4 0 4-2m-8 7 2-2 2 2'],
    '绝世非酋': ['#9baeff', 'M18 3L6 18h9l-1 11 12-16h-9z'],
    '万里挑一非酋': ['#ec9cdb', 'M27 14A11 11 0 1 1 18 5 8 8 0 0 0 27 14zM24 3v7m-3-4h6'],
    '万里挑一绝世非酋': ['#ff92ad', 'M6 16a10 10 0 1 1 20 0 10 10 0 1 1-20 0M3 25L29 7M11 5l10 22'],
};

function decorateRating(title, rating) {
    const art = ratingArt[rating];
    if (!art) return;
    const head = title.parentElement;
    head.style.setProperty('--foil', art[0]);
    head.classList.add('rated');
    head.insertAdjacentHTML('afterbegin', `<svg class="rating-emblem" viewBox="0 0 48 48" aria-hidden="true">
        <path class="facet" d="M24 1 44 13v22L24 47 4 35V13Z"/>
        <path d="M18 3 3 12v8m0 8v8l15 9m12 0 15-9v-8m0-8v-8L30 3" opacity=".6"/>
        <path transform="translate(8 8)" stroke-width="1.9" d="${art[1]}"/>
    </svg>`);
}

function outcomeLabel(card, draw) {
    if (card.silverDef?.hasUp) {
        if (draw.record.is_up == null) return '';
        return Number(draw.record.is_up) === 0 ? '歪' : '';
    }
    if (!card.featured || typeof draw.isStandard !== 'boolean') return '';
    return draw.isStandard ? '歪' : '';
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

function silverStatsApi() {
    return typeof window !== 'undefined' && window.SilverStats ? window.SilverStats : null;
}

function silverOddsExplanation(rule, up) {
    if (rule.estimate) {
        const target = up ? 'UP' : '五星';
        const pct = value => (value * 100).toFixed(1) + '%';
        return '12 月 19 日公告中，' + target + '基础概率为 ' + pct(rule.base) +
            '，从第 66 抽开始提升，第 ' + (rule.hard - 1) + ' 抽达到 ' + pct(rule.peak) +
            '，第 ' + rule.hard + ' 抽必出' + target + '。' + (up ? '歪出常驻五星不会重置 UP 计数。' : '') +
            '中间每抽的概率未公布，曲线按综合概率 ' + pct(rule.consolidated) + ' 拟合，仅供参考。';
    }
    return `社区估算（非官方）：基础五星概率 ${(rule.base * 100).toFixed(1)}%，第 ${rule.hard} 抽硬保底；达到 ${rule.hard} 抽后不再预测后续。`;
}

const gachaResourceNames = {
    genshin: '原石',
    starRail: '星琼',
    wuWa: '星声',
    zzz: '菲林',
    miliastra: '抽卡资源',
    silver: '反应釜晶体'
};

function summarizeGachaDraws(draws, topRank) {
    const top = draws.filter(draw => draw.rank === topRank);
    const intervals = top.map(draw => draw.interval).filter(value => value != null);
    const featuredIntervals = top.map(draw => draw.featuredInterval).filter(value => value != null);
    const lastTopIndex = draws.findIndex(draw => draw.rank === topRank);
    const counted = lastTopIndex >= 0 ? draws.length - lastTopIndex : 0;
    const firstFeaturedIndex = draws.findIndex(draw => draw.rank === topRank && draw.isStandard === false);
    const featuredCount = top.filter(draw => draw.isStandard === false).length;
    const featuredCounted = firstFeaturedIndex >= 0 ? draws.length - firstFeaturedIndex : 0;
    const chanceDraws = top.filter(draw => draw.isChance);
    const wins = chanceDraws.filter(draw => draw.isStandard === false).length;
    return {
        top, intervals, featuredIntervals, counted, featuredCount, featuredCounted,
        average: top.length ? counted / top.length : null,
        averageFeatured: featuredCount ? featuredCounted / featuredCount : null,
        wins,
        chances: chanceDraws.length
    };
}

function showLatestDraws(card) {
    const { element, game, stats, levels } = card;
    const latest = element.querySelector('.pool-latest');
    latest.replaceChildren();
    const label = document.createElement('span');
    label.textContent = '最近' + levels[0][1];
    latest.append(label);
    if (!stats.top.length) {
        latest.append('暂无记录');
        return;
    }
    for (const draw of stats.top.slice(0, 3)) {
        const avatar = drawArt.avatar(game, draw);
        const chip = document.createElement('span');
        chip.className = 'draw-chip';
        if (avatar) chip.append(avatar);
        const name = document.createElement('b');
        name.textContent = draw.record.name || '未知物品';
        chip.append(name);
        chip.title = [name.textContent, draw.day, draw.interval && draw.interval + ' 抽'].filter(Boolean).join(' · ');
        latest.append(chip);
    }
}

function createGachaAnalysis(root, signal, game) {
    void Companion.promptDownload(game, signal);
    const nav = root.closest('#tool-container')?.querySelector('.tool-nav');
    const toolbar = root.querySelector('.tool-header');
    if (nav && toolbar) {
        const home = nav.parentElement;
        toolbar.prepend(nav);
        signal.addEventListener('abort', () => home.prepend(nav), { once: true });
    }
    const container = root.querySelector('#record-display');
    const wrapper = container.parentElement;
    const silver = game === 'silver' ? silverStatsApi() : null;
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
        <div class="analysis-filters-actions">
            <output class="analysis-draw-total" aria-live="polite"></output>
            <button type="button" class="analysis-overview-toggle" aria-expanded="false" aria-controls="analysis-overview-panel" hidden>
                <span class="analysis-overview-toggle-label">统计详情</span><span class="overview-chevron" aria-hidden="true"></span>
            </button>
        </div>
    `;
    wrapper.before(controls);
    let overview = null;
    let overviewExpanded = false;
    const overviewToggle = controls.querySelector('.analysis-overview-toggle');
    overview = document.createElement('section');
    overview.id = 'analysis-overview-panel';
    overview.className = 'silver-overview';
    overview.hidden = true;
    if (silver) {
        overview.setAttribute('aria-label', '白银之城抽卡总览');
        overview.innerHTML = `
            <div class="silver-overview-clip"><div class="silver-overview-grid silver-overview--silver">
                <div class="silver-overview-item" title="当前时间范围内的全部破幕记录"><span>总抽数</span><strong data-silver-metric="total">0</strong></div>
                <div class="silver-overview-item" title="按破幕记录统计的五星数量"><span>五星</span><strong data-silver-metric="gold">0</strong></div>
                <div class="silver-overview-item silver-overview-item--purple" title="按破幕记录统计的四星数量"><span>四星</span><strong data-silver-metric="purple">0</strong></div>
                <div class="silver-overview-item"><span>平均五星</span><strong data-silver-metric="avg">—</strong></div>
                <div class="silver-overview-item silver-overview-item--purple"><span>平均UP</span><strong data-silver-metric="avgUp">—</strong></div>
                <div class="silver-overview-item" title="按 160 反应釜晶体 / 抽折算（1.0 口径，不计抽卡券等实际支付方式）"><span>折算反应釜晶体</span><strong data-silver-metric="crystals">0</strong></div>
            </div></div>
        `;
    } else {
        overview.setAttribute('aria-label', '抽卡总览');
        overview.innerHTML = `
            <div class="silver-overview-clip"><div class="silver-overview-grid silver-overview--generic">
                <div class="silver-overview-item" title="当前时间范围内的全部记录"><span>总抽数</span><strong data-overview-metric="total">0</strong></div>
                <div class="silver-overview-item" title="按最高稀有度统计的数量"><span data-overview-label="top">最高稀有度</span><strong data-overview-metric="top">0</strong></div>
                <div class="silver-overview-item"><span data-overview-label="avg">平均最高稀有度</span><strong data-overview-metric="avg">—</strong></div>
                <div class="silver-overview-item silver-overview-item--purple" title="按 160 抽卡资源 / 抽折算（仅作参考）"><span data-overview-label="currency">折算抽卡资源</span><strong data-overview-metric="currency">0</strong></div>
            </div></div>
        `;
    }
    controls.append(overview);
    const rangeSelect = controls.querySelector('select');
    const dates = controls.querySelector('.analysis-dates');
    const [startDate, endDate] = dates.querySelectorAll('input');
    const saveRange = rangePreference('gacha-range-' + game, rangeSelect, startDate, endDate);
    dates.hidden = rangeSelect.value !== 'custom';
    mountSelects(controls, signal);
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
        overviewToggle.hidden = !cards.length;
        overviewToggle.setAttribute('aria-expanded', String(overviewExpanded && cards.length > 0));
        overviewToggle.querySelector('.analysis-overview-toggle-label').textContent = overviewExpanded ? '收起统计' : '统计详情';
        overview.hidden = !cards.length;
        overview.dataset.expanded = String(overviewExpanded && cards.length > 0);
        overview.setAttribute('aria-hidden', String(!(overviewExpanded && cards.length > 0)));
        if (cards.length && overviewExpanded) {
            const draws = cards.flatMap(card => card.filtered);
            if (silver) {
                const stats = silver.computeAll(draws.map(draw => draw.record));
                const metric = name => overview.querySelector('[data-silver-metric="' + name + '"]');
                metric('total').textContent = stats.overall.total.toLocaleString('zh-CN');
                metric('gold').textContent = String(stats.overall.counts[5]);
                metric('purple').textContent = String(stats.overall.counts[4]);
                metric('avg').textContent = gachaFormatAverage(stats.overall.avg5);
                const upCount = cards.reduce((count, card) => count + card.stats.featuredCount, 0);
                const upCounted = cards.reduce((count, card) => count + card.stats.featuredCounted, 0);
                metric('avgUp').textContent = upCount ? gachaFormatAverage(upCounted / upCount) : '—';
                metric('crystals').textContent = stats.overall.spentCrystals.toLocaleString('zh-CN');
            } else {
                const topLabels = [...new Set(cards.map(card => card.levels[0][1]))];
                const topLabel = topLabels.length === 1 ? topLabels[0] : '最高稀有度';
                let currency = gachaResourceNames[game] || '抽卡资源';
                if (game === 'miliastra') {
                    const poolNames = new Set(cards.map(card => card.name));
                    if (poolNames.size === 1 && poolNames.has('常驻颂愿')) currency = '重现晶簇';
                    else if (poolNames.size === 1 && poolNames.has('活动颂愿')) currency = '事象凝核';
                    else currency = '抽卡资源';
                }
                const total = draws.length;
                const topCount = cards.reduce((count, card) => count + card.stats.top.length, 0);
                const counted = cards.reduce((count, card) => count + card.stats.counted, 0);
                const metric = name => overview.querySelector('[data-overview-metric="' + name + '"]');
                metric('total').textContent = total.toLocaleString('zh-CN');
                metric('top').textContent = String(topCount);
                metric('avg').textContent = counted && topCount ? gachaFormatAverage(counted / topCount) : '—';
                metric('currency').textContent = (total * 160).toLocaleString('zh-CN');
                overview.querySelector('[data-overview-label="top"]').textContent = topLabel;
                overview.querySelector('[data-overview-label="avg"]').textContent = '平均' + topLabel;
                overview.querySelector('[data-overview-label="currency"]').textContent = '折算' + currency;
                metric('currency').parentElement.title = `按 160 ${currency} / 抽折算（仅作参考，不计抽卡券等实际支付方式）`;
            }
        }
        if (expanded) renderExpanded(expanded);
    }
    controls.addEventListener('change', () => { saveRange(); updateRange(); }, { signal });
    overviewToggle.addEventListener('click', () => {
        overviewExpanded = !overviewExpanded;
        updateRange();
    }, { signal });

    function setRecords(records, commonItems) {
        const restore = expanded && { name: expanded.name, insight: expanded.insight, mode: expanded.mode };
        overviewExpanded = false;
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
            empty.textContent = game === 'silver'
                ? '暂无破幕记录。请先登录白银之城 PC 客户端（官服、国际服或 B 服），再点击「刷新数据」。'
                : '暂无抽卡记录。打开游戏内的记录页面后，点击刷新数据。';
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
        const classify = game === 'silver' ? record => silver.recordFlag(record.is_up ?? record.isUp) ? false : undefined
            : featured?.chance === 1 ? () => false
            : featured && name !== '集录祈愿' && commonItems.length
                ? record => isCommonItem(record.name, record.timestamp || record.time, commonItems) : null;
        const draws = preparePoolDraws(records, topRank, classify, featured?.chance !== 1);
        const element = document.createElement('article');
        element.className = 'card-pool analysis-pool';
        const panelId = game + '-pool-' + index;
        element.innerHTML = `
            <div class="pool-header">
                <button class="pool-open" type="button" aria-expanded="false" aria-controls="${panelId}">
                    <span class="card-title"></span><span class="pool-total"><b></b> 抽</span><span class="pool-chevron" aria-hidden="true"></span>
                </button>
            </div>
            <div class="pool-summary">
                <div class="pool-avg pool-avg--top">
                    <span class="pool-avg-label"></span><strong></strong>
                </div>
                <div class="pool-avg pool-avg--featured">
                    <span>平均 UP</span><strong></strong>
                </div>
            </div>
            <div class="pool-latest"></div>
            <p class="pool-progress-text"></p>
            <div class="pool-expansion" id="${panelId}" hidden></div>
        `;
        element.querySelector('.card-title').textContent = name;
        const silverAll = silver ? silver.computePool(name, silver.toChronological(records)) : null;
        const button = element.querySelector('.pool-open');
        const card = {
            game, name, element, button, levels, topRank, draws, featured,
            panel: element.querySelector('.pool-expansion'), mode: 'top', insight: 'score',
            silverAll, silverDef: silver?.POOL_BY_NAME?.[name] || null
        };
        element.addEventListener('click', event => {
            if (event.target.closest('.pool-open') || !event.target.closest('button, .pool-expansion, a, input, select')) toggle(card);
        });
        return card;
    }

    function updateSummary(card) {
        const { draws, element, levels, filtered, stats } = card;
        function setProgress(historyParts, overviewOnly = []) {
            card.historyProgress = historyParts;
            element.querySelector('.pool-progress-text').textContent = historyParts.concat(overviewOnly).join(' · ');
        }
        showLatestDraws(card);
        element.querySelector('.pool-total b').textContent = filtered.length.toLocaleString('zh-CN');
        element.querySelector('.pool-avg-label').textContent = '平均' + levels[0][1];
        const secondary = element.querySelector('.pool-avg--featured');
        const secondaryLabel = secondary.querySelector('span');
        const secondaryValue = secondary.querySelector('strong');
        if (silver) {
            const rangeStats = silver.computePool(card.name, silver.toChronological(filtered.map(draw => draw.record)));
            card.silverRange = rangeStats;
            element.querySelector('.pool-avg--top strong').textContent = gachaFormatAverage(rangeStats.avg5);
            if (rangeStats.hasUp) {
                secondary.removeAttribute('title');
                secondaryLabel.textContent = '平均UP';
                secondaryValue.textContent = gachaFormatAverage(stats.averageFeatured);
            } else {
                secondary.title = '当前时间范围内获得的五星物品数量';
                secondaryLabel.textContent = '五星次数';
                secondaryValue.textContent = String(rangeStats.counts[5]);
            }
            const all = card.silverAll;
            if (!all || all.pityStatus === 'empty') setProgress(['暂无破幕记录']);
            else if (all.pityStatus === 'invalid') setProgress(['已垫 ' + all.currentPity + ' 抽，已超过 ' + all.hardPity + ' 抽保底，请核对记录']);
            else if (all.pityStatus === 'debut_limit') setProgress(['已记录 ' + all.total + ' 抽，首演 ' + all.hardPity + ' 抽保底已达成']);
            else {
                const parts = ['已垫 ' + all.currentPity + ' 抽'];
                if (all.remaining !== null) parts.push((all.hasUp ? '距 UP 保底 ' : '距保底 ') + all.remaining + ' 抽');
                if (all.hasUp) parts.push('距上次五星 ' + all.sinceAny + ' 抽');
                if (all.historyError) parts.push('历史记录异常');
                setProgress(parts);
            }
            return;
        }
        element.querySelector('.pool-avg--top strong').textContent = gachaFormatAverage(stats.average);
        if (card.featured) {
            secondary.removeAttribute('title');
            secondaryLabel.textContent = '平均 UP';
            secondaryValue.textContent = gachaFormatAverage(stats.averageFeatured);
        } else {
            secondary.title = '当前时间范围内获得的最高稀有度物品数量';
            secondaryLabel.textContent = levels[0][1] + ' 次数';
            secondaryValue.textContent = String(stats.top.length);
        }
        function waitFor([rank, label]) {
            const index = draws.findIndex(draw => draw.rank === rank);
            return index >= 0 ? '距上次' + label + ' ' + index + ' 抽' : label + '尚未出现';
        }
        const waits = [waitFor(levels[0])];
        if (card.featured) {
            const index = draws.findIndex(draw => draw.rank === card.topRank && draw.isStandard === false);
            waits.unshift(index >= 0 ? `距上次 UP ${index} 抽` : '距上次 UP —');
        }
        setProgress(waits, [waitFor(levels[1])]);
    }

    function toggle(card, animate = !reducedMotion.matches) {
        const before = new Map();
        if (animate) cards.forEach(({ element }) => {
            if (element.getClientRects().length) before.set(element, element.getBoundingClientRect());
        });
        activeAnimations.forEach(animation => animation.cancel());
        activeAnimations.clear();
        const wasExpanded = expanded === card;
        const viewport = wrapper.getBoundingClientRect();
        if (!wasExpanded) card.returnOffset = card.element.getBoundingClientRect().top - viewport.top;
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
        // An expanded card spans both columns. Anchor its own header after the grid reflows.
        const placed = card.element.getBoundingClientRect();
        const offset = expanded ? 1 : Math.max(0, Math.min(card.returnOffset ?? 0, wrapper.clientHeight - placed.height));
        wrapper.scrollTop += placed.top - viewport.top - offset;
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
        const rule = gachaPityRules[game]?.[card.silverDef?.name || card.name];
        const fixed = silver ? !card.silverRange?.hasUp : !card.featured;
        const estimate = stats.average;
        const rating = getPoolRating({
            average: estimate,
            averageFeatured: fixed || card.featured?.chance === 1 ? null : stats.averageFeatured
        }, game, card.silverDef?.name || card.name);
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
                    <div class="pool-history-heading">
                        <h4>抽卡记录</h4>
                        <div class="pool-history-progress"></div>
                    </div>
                    <div class="pool-history-tabs">
                        <button type="button" data-history="top">${levels[0][1]}记录</button>
                        <button type="button" data-history="sections" title="按月份分组查看${levels[0][1]}记录">分节显示</button>
                        <button type="button" data-history="all">全部记录</button>
                        <button type="button" class="history-share" aria-label="分享记录" title="分享记录" aria-haspopup="dialog">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/>
                                <path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/>
                            </svg>
                        </button>
                        <button type="button" class="history-zoom" aria-label="放大记录" title="放大记录" aria-pressed="false">
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/></svg>
                        </button>
                    </div>
                </div>
                <div class="pool-history-rows" tabindex="0" aria-label="滚动查看更多抽卡记录"></div>
                <p class="pool-history-status" role="status"></p>
            </section>
        `;

        const progress = panel.querySelector('.pool-history-progress');
        for (const text of card.historyProgress) {
            const item = document.createElement('span');
            item.textContent = text;
            progress.append(item);
        }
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
            const title = insight.querySelector('.pool-career');
            title.textContent = rating || '手气待揭晓';
            decorateRating(title, rating);
            title.title = !rating ? '出货后解锁娱乐评级' :
                    !fixed && card.featured?.chance !== 1 && stats.averageFeatured != null ? '按平均 UP 间隔评级' : '按截止最后一个最高稀有度的抽数评级';
            insight.querySelector('.pool-win-rate').textContent = stats.chances ? (stats.wins / stats.chances * 100).toFixed(1) + '%' : '—';
            insight.querySelector('.pool-win-sample').textContent = stats.chances ? stats.wins + ' / ' + stats.chances + ' 次' : '';
            if (silver) {
                const metric = insight.querySelector('.pool-win-rate').parentElement;
                const rangeSilver = card.silverRange;
                if (rangeSilver?.hasUp) {
                    metric.removeAttribute('title');
                    metric.querySelector('span').textContent = '平均UP';
                    metric.querySelector('strong').textContent = gachaFormatAverage(stats.averageFeatured);
                    metric.querySelector('.pool-win-sample').textContent = stats.featuredCount
                        ? stats.featuredCount + ' 次 UP' : '';
                } else {
                    metric.title = '按破幕记录的颜色统计';
                    metric.querySelector('span').textContent = '五星 / 四星';
                    metric.querySelector('strong').textContent = [5, 4].map(rank => filtered.filter(draw => draw.rank === rank).length).join(' / ');
                    metric.querySelector('.pool-win-sample').textContent = '';
                }
            }
            if (!silver && (fixed || card.featured?.chance === 1)) {
                const metric = insight.querySelector('.pool-win-rate').parentElement;
                metric.title = '最高稀有度数量 ÷ 当前区间抽数';
                metric.querySelector('span').textContent = levels[0][1] + '出货率';
                metric.querySelector('strong').textContent = filtered.length ? (stats.top.length * 100 / filtered.length).toFixed(2) + '%' : '—';
                metric.querySelector('small').textContent = stats.top.length + ' / ' + filtered.length + ' 抽';
            }
            const sorted = [...stats.intervals].sort((a, b) => a - b);
            insight.querySelector('.pool-best-worst').textContent = sorted.length ? sorted[0] + ' / ' + sorted.at(-1) + ' 抽' : '—';

            const rhythm = document.createElement('div');
            rhythm.className = 'rating-rhythm';
            const recent = stats.top.filter(draw => draw.interval != null).slice(0, 12).reverse();
            const hard = rule?.hard || 90;
            const early = sorted.filter(n => n <= Math.floor(hard * .39)).length;
            const caption = document.createElement('span');
            caption.textContent = '提前出货  ·  ' + early + ' / ' + sorted.length + ' 次';
            caption.title = '以完整间隔中 ' + Math.floor(hard * .39) + ' 抽内出货为准，仅供娱乐';
            rhythm.append(caption);
            if (recent.length) {
                const bars = document.createElement('div');
                bars.className = 'rating-bars';
                for (const draw of recent) {
                    const bar = document.createElement('i');
                    bar.style.height = Math.max(10, Math.min(100, draw.interval / hard * 100)) + '%';
                    bar.style.background = draw.interval <= hard * .39 ? '#71dfc3' : draw.interval >= hard * .73 ? '#f595b1' : '#f6d385';
                    const outcome = outcomeLabel(card, draw);
                    if (outcome) {
                        bar.dataset.outcome = outcome;
                        bars.classList.add('with-outcomes');
                    }
                    bar.title = [draw.record.name, draw.interval + ' 抽', outcome].filter(Boolean).join(' · ');
                    bars.append(bar);
                }
                rhythm.append(bars);
                const key = document.createElement('small');
                key.textContent = '最近 ' + recent.length + ' 次出货  ·  从左到右';
                rhythm.append(key);
            }
            insight.querySelector('.pool-rating-stats').append(rhythm);
            const entries = levels.map(([rank, label]) => [label, filtered.filter(draw => draw.rank === rank).length]);
            const namedCount = entries.reduce((total, [, value]) => total + value, 0);
            if (namedCount !== filtered.length) entries.push(['其他', filtered.length - namedCount]);
            NekoCharts.donut(insight.querySelector('.chart-surface--rating'), entries, {
                legendVisible: false, label: '区间抽数', format: count => count.toLocaleString('zh-CN') + ' 抽', colors: NekoCharts.ranks
            });
            const legend = document.createElement('div');
            legend.className = 'pool-rank-counts';
            entries.forEach(([label, count], i) => {
                const item = document.createElement('span');
                item.style.setProperty('--rank-color', NekoCharts.ranks[i] || 'currentColor');
                item.textContent = label + ' ' + count.toLocaleString('zh-CN');
                legend.append(item);
            });
            insight.querySelector('.pool-ring').append(legend);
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
            const { counts, captions } = dropBuckets(stats.intervals, rule?.hard);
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
            const featured = card.featured;
            const silverUp = Boolean(silver && card.silverDef?.hasUp);
            const recordedPity = card.draws.findIndex(draw => draw.rank === card.topRank);
            const featuredCompleted = featured?.once && card.draws.some(draw => draw.rank === card.topRank && draw.isStandard === false);
            if (!rule || (rule.once && recordedPity >= 0) || featuredCompleted) {
                insight.innerHTML = '<div class="pool-streaks pool-odds-notice"></div>';
                insight.firstElementChild.textContent = rule
                    ? (featuredCompleted ? '这张卡池在取得 UP 后已结束。' : '这张卡池的首个保底已达成，后续不再使用这套保底规则。')
                    : '暂未确认这个卡池适用的保底规则。';
                return;
            }
            if (silver && (card.silverAll?.pityStatus === 'debut_limit' || card.silverAll?.pityStatus === 'invalid')) {
                insight.innerHTML = '<div class="pool-streaks pool-odds-notice"></div>';
                insight.firstElementChild.textContent = card.silverAll.pityStatus === 'debut_limit'
                    ? '首演已记录 ' + card.silverAll.total + ' 抽，保底已达成，不再预测后续。'
                    : '已导入记录超过保底抽数，请先核对记录。';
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
            const personal = personalTopDropRates(rule, card.draws, card.topRank, silverUp);
            const autoSilverPity = silver ? (card.silverAll?.currentPity ?? 0) : null;
            const lastUpIndex = card.draws.findIndex(draw => draw.rank === card.topRank && draw.isStandard === false);
            const autoSinceUp = lastUpIndex >= 0 ? lastUpIndex : Math.min(card.draws.length, rule.hard * 2 - 1);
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
            const pityLabel = insight.querySelector('.pool-odds-progress label');
            const donut = insight.querySelector('.chart-surface--rating');
            const chart = insight.querySelector('.chart-surface--draws');
            const segments = insight.querySelector('.pool-odds-ranges');
            const percent = value => value === 1 ? '100%' : value >= .9995 ? '≈100%' : (value * 100).toFixed(1) + '%';
            const color = [...NekoCharts.ranks, ...NekoCharts.palette.slice(4)];
            togglePersonal.checked = Boolean(personal && card.personalOdds);
            toggleFeatured.checked = Boolean(featured && card.featuredOdds !== false);

            function isUpTargetMode() {
                return Boolean(!silver && toggleFeatured.checked && featured && !featured.unknown
                    && featured.chance > 0 && featured.chance < 1);
            }

            function syncInput() {
                const upMode = isUpTargetMode();
                const max = upMode ? rule.hard * 2 - 1 : rule.hard - 1;
                pityInput.max = String(max);
                if (silver) pityLabel.textContent = silverUp ? '已垫抽数（距上次 UP）' : '已垫抽数（距上次五星）';
                else pityLabel.textContent = upMode ? '已垫抽数（距上次 UP）' : '已垫抽数';
                if (card.oddsPity !== undefined && card.oddsPity !== null) {
                    if (card.oddsPity === '') {
                        pityInput.value = '';
                    } else {
                        let value = Number(card.oddsPity);
                        if (!Number.isFinite(value)) {
                            card.oddsPity = undefined;
                            pityInput.value = '';
                        } else {
                            value = Math.max(0, Math.min(max, Math.floor(value)));
                            pityInput.value = String(value);
                            if (String(value) !== String(card.oddsPity)) card.oddsPity = String(value);
                        }
                    }
                } else if (silver) {
                    pityInput.value = String(autoSilverPity);
                } else if (upMode) {
                    pityInput.value = String(autoSinceUp);
                } else {
                    pityInput.value = known ? String(recordedPity) : inferred ? String(card.draws.length) : '';
                }
            }

            function computeForecast(rates) {
                const value = pityInput.valueAsNumber;
                if (silver) return nextTopDrop(rule, value, rates, 1);
                const useFeatured = toggleFeatured.checked && featured;
                if (isUpTargetMode()) {
                    const exact = known && value === autoSinceUp;
                    if (exact) return nextTopDrop(rule, recordedPity, rates, guaranteed ? 1 : featured.chance);
                    return nextFeaturedDrop(rule, value, rates, featured.chance);
                }
                return nextTopDrop(rule, value, rates, useFeatured ? (guaranteed ? 1 : featured.chance) : 1);
            }

            function updateOdds() {
                const useFeatured = Boolean(!silver && toggleFeatured.checked && featured);
                const upMode = isUpTargetMode();
                const value = pityInput.valueAsNumber;
                const personalized = Boolean(togglePersonal.checked && personal);
                const targetIsUp = silverUp || useFeatured;
                const label = targetIsUp ? 'UP' : rank;
                const exactUpState = upMode && known && value === autoSinceUp;
                const effectiveFeaturedChance = useFeatured
                    ? (upMode ? (exactUpState && guaranteed ? 1 : featured.chance) : (guaranteed ? 1 : featured.chance)) : 1;
                const result = computeForecast(personalized ? personal.rates : undefined);
                insight.querySelector('.pool-odds-next-label').textContent = '下一抽 ' + label;
                insight.querySelector('.pool-odds-ring-title').textContent = '下一次 ' + label + ' 落点';
                if (silver) {
                    const state = card.oddsPity === undefined || card.oddsPity === null || card.oddsPity === ''
                        ? `默认按已导入记录推算，距上次${silverUp ? ' UP ' : '五星 '}${autoSilverPity} 抽。`
                        : '按手动输入的已垫抽数计算。';
                    insight.querySelector('[role="tooltip"]').textContent =
                        `${state}${silverOddsExplanation(rule, silverUp)}单池超过 ${personalOddsThreshold} 抽且有完整${silverUp ? " UP " : "五星"}间隔时可按记录微调，虚线为原模型。单抽曲线假定此前还未取得目标，累计曲线表示截至该抽至少取得一次。圆环中心显示累计达到 50% 的抽数；期望是按首次出货分布计算的平均抽数。`;
                } else {
                    const source = upMode
                        ? (exactUpState
                            ? `默认按已导入记录推算（距上次 UP ${autoSinceUp} 抽）。`
                            : `按距上次 UP 抽数估算：已连续 ${Number.isFinite(value) ? value : 0} 抽没有 UP，其中可能已经歪过一次并进入大保底。`)
                        : (known ? '默认按最后一次出货后的已导入记录计数。'
                            : inferred ? '按新手池已导入记录估算，可手动修正。' : '垫抽记录不完整，请填游戏内抽数。');
                    const soft = rule.soft ? `第 ${rule.soft} 抽起采用社区软保底估算。` : '硬保底前按基础概率估算。';
                    let upNote = '';
                    if (useFeatured) {
                        if (upMode && !exactUpState) {
                            upNote = `按 50/50 与大保底规则作条件估算：已连续 ${Number.isFinite(value) ? value : 0} 抽没有 UP，其中可能已经歪过一次。${featured.note || ''}`;
                        } else {
                            upNote = `本次${rank}命中 UP 概率 ${percent(effectiveFeaturedChance)}。${guaranteed ? '按最近一次歪卡计入大保底。' : featured.note || ''}${!guaranteed && !featured.unknown && effectiveFeaturedChance < 1 && lastRarity?.isStandard === undefined ? '缺少可判定的上一条记录，按未触发大保底估算。' : ''}`;
                        }
                    }
                    insight.querySelector('[role="tooltip"]').textContent =
                        `${source}基础概率 ${percent(rule.base)}，第 ${rule.hard} 抽硬保底。${soft}${upNote}单抽曲线假定此前还未取得目标，累计曲线表示截至该抽至少取得一次。圆环中心显示累计达到 50% 的抽数；期望是按首次出货分布计算的平均抽数。超过 ${personalOddsThreshold} 抽后可按历史间隔微调；虚线为原模型。`;
                }
                sample.hidden = !personalized && !silver;
                sample.textContent = personalized ? `${personal.cycles} 个完整${silverUp ? ' UP ' : '出货'}间隔 · 保留游戏硬保底`
                    : silver ? (rule.estimate ? '第 66 抽起递增 · 逐抽概率为拟合值' : '首演剧目 · 基础概率估算') : '';
                segments.replaceChildren();
                const rising = rule.estimate && value >= rule.soft - 1 && value < rule.hard - 2;
                next.textContent = !result ? '—' : rising ? '≈' + (result.nextPull * 100).toFixed(2) + '%' : percent(result.nextPull);
                forecast.textContent = result ? percent(result.nextTen) : '—';
                expectedLabel.textContent = label + '期望';
                expected.textContent = result ? `还需 ${result.expected.toFixed(1)} 抽` : '—';
                remaining.textContent = result
                    ? (targetIsUp ? `最迟 ${result.remaining} 抽出 UP` : `距硬保底 ${result.remaining} 抽`) : '';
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
                    const base = computeForecast(undefined).curve;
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
                resizePanel(() => { syncInput(); updateOdds(); });
            });
            togglePersonal.addEventListener('change', () => {
                card.personalOdds = togglePersonal.checked;
                resizePanel(updateOdds);
            });
            syncInput();
            updateOdds();
        }

        function showInsight() {
            NekoCharts.disposeWithin(insight);
            tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.insight === card.insight)));
            moveTab(tabs.find(tab => tab.dataset.insight === card.insight));
            if (card.insight === 'trend') renderTrend();
            else if (card.insight === 'odds') renderOdds();
            else renderScore();
        }
        let resizing;
        function resizePanel(change) {
            const from = panel.getBoundingClientRect().height;
            resizing?.cancel();
            change();
            if (!reducedMotion.matches && panel.offsetHeight !== from) {
                const to = panel.offsetHeight;
                resizing = panel.animate([{ height: from + 'px' }, { height: to + 'px' }],
                    { duration: 260, easing: 'cubic-bezier(.22,.75,.25,1)' });
            }
        }
        tabs.forEach(tab => tab.onclick = () => {
            if (tab.dataset.insight === card.insight) return;
            card.insight = tab.dataset.insight;
            resizePanel(showInsight);
            fadePageIn(insight);
        });
        showInsight();
        createGachaHistory(panel, card);
    }

    signal.addEventListener('abort', () => activeAnimations.forEach(animation => animation.cancel()), { once: true });
    return { setRecords };
}
function createGachaPlayerMenu(root, signal, { uids, lastUid, table, onSelect, formatUid = value => value }) {
    const trigger = root.querySelector('.selected-display');
    const panel = root.querySelector('.player-options');
    const dropdown = mountDropdown(trigger, panel, signal);
    let revision = 0;
    function pick(value) {
        trigger.dataset.value = value || '';
        trigger.textContent = value ? formatUid(value) : '请先刷新数据';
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
            option.textContent = formatUid(uid);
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
                remove.setAttribute('aria-label', '删除 UID ' + formatUid(uid) + ' 的记录');
                remove.onclick = async () => {
                    if (!await confirmAction('确定删除 UID ' + formatUid(uid) + ' 的所有记录吗？')) return;
                dropdown.close(true);
                try {
                    await window.electronAPI.invoke('delete-gacha-records', uid, table);
                    if (signal.aborted) return;
                    const preferred = trigger.dataset.value === uid && lastUid ? await window.electronAPI.invoke(lastUid) : trigger.dataset.value;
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
