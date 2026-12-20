const NekoCharts = (() => {
    const palette = ['#c8abd8', '#92c5bb', '#e0bf92', '#9cadcf', '#d6a0b3', '#adbf91', '#d6a78f', '#b3a8c6'];
    const ranks = ['#f3c981', '#c8b7ff', '#80adff', '#a9d68b'];
    const ink = '#f0edf2';
    const muted = '#d0c9d3';
    const gridLine = 'rgba(234, 220, 240, .16)';
    const instances = new Map();
    const pendingResize = new Set();
    let resizeFrame = 0;
    const resize = new ResizeObserver(entries => {
        entries.forEach(({ target }) => pendingResize.add(target));
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0;
            for (const target of pendingResize) {
                const chart = instances.get(target);
                const { clientWidth: width, clientHeight: height } = target;
                if (chart && width && height && (chart.getWidth() !== width || chart.getHeight() !== height)) {
                    chart.resize({ width, height, silent: true });
                }
            }
            pendingResize.clear();
        });
    });

    function disposeWithin(root) {
        for (const [element, chart] of instances) {
            if (root.contains(element)) {
                pendingResize.delete(element);
                resize.unobserve(element);
                chart.dispose();
                instances.delete(element);
            }
        }
    }

    function draw(element, options, hasData = true) {
        if (!element?.isConnected) return;
        let chart = instances.get(element);
        if (!chart) {
            chart = echarts.init(element, undefined, {
                renderer: 'canvas',
                devicePixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
                width: element.clientWidth || 320,
                height: element.clientHeight || 220
            });
            instances.set(element, chart);
            resize.observe(element);
        }
        chart.setOption({
            color: palette,
            textStyle: { color: ink, fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif' },
            animationDuration: 420,
            animationDurationUpdate: 180,
            animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
            aria: { enabled: true },
            ...(hasData ? options : {
                graphic: {
                    type: 'text', left: 'center', top: 'middle',
                    style: { text: '暂无数据', fill: muted, fontSize: 14 }
                }
            })
        }, true);
        return chart;
    }

    function hours(value) {
        const number = Number(value) || 0;
        return number > 0 && number < 1 ? `${Math.max(1, Math.round(number * 60))} 分钟` : `${number.toFixed(1)} 小时`;
    }

    const tooltip = {
        renderMode: 'html', confine: true, backgroundColor: '#322e38', borderColor: '#62566b',
        textStyle: { color: ink, fontSize: 12 }, padding: [6, 9],
        transitionDuration: 0, showDelay: 0, hideDelay: 55, enterable: false,
        extraCssText: 'box-shadow:0 6px 18px rgba(0,0,0,.24);border-radius:7px;',
        axisPointer: { animation: false }
    };
    const axes = {
        axisLine: { lineStyle: { color: gridLine } },
        axisTick: { show: false },
        axisLabel: { color: muted, hideOverlap: true }
    };
    const valueAxis = {
        ...axes, type: 'value', min: 0,
        axisLabel: { ...axes.axisLabel, formatter: '{value} h' },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } }
    };
    const legend = {
        type: 'scroll', bottom: 4, left: 'center', width: '88%', icon: 'circle',
        textStyle: { color: muted }, pageTextStyle: { color: muted }, pageIconColor: muted
    };

    function line(element, labels, datasets, { average = false, zoom = false, unit = 'h' } = {}) {
        const values = datasets[0]?.values.filter(value => value > 0) || [];
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        const showLegend = datasets.length > 1;
        const format = unit === 'h' ? hours : unit === '%' ? value => value < 100 && value >= 99.95 ? '≈100%' : Number(value).toFixed(1) + '%' : value => value + ' ' + unit;
        const series = datasets.map(({ name, values, color, dashed }, index) => {
            const shade = color || palette[index % palette.length];
            return {
                name, type: 'line', data: values, showSymbol: labels.length < 10, symbolSize: 5,
                smooth: .3, smoothMonotone: 'x', emphasis: { scale: false },
                animationDurationUpdate: 0,
                itemStyle: { color: shade }, lineStyle: { width: dashed ? 1.5 : 2.5, type: dashed ? 'dashed' : 'solid' },
                endLabel: { show: false },
                areaStyle: showLegend ? undefined : {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        { offset: 0, color: 'rgba(200, 171, 216, .25)' },
                        { offset: 1, color: 'rgba(200, 171, 216, .02)' }
                    ])
                },
                markLine: index === 0 && average && mean > 0 ? {
                    silent: true, symbol: 'none', lineStyle: { color: '#f3c981', type: 'dashed' },
                    label: { formatter: `均值 ${format(mean)}`, position: 'insideEndTop', color: '#f3c981' },
                    data: [{ yAxis: mean }]
                } : undefined
            };
        });
        draw(element, {
            legend: showLegend ? legend : undefined,
            grid: { left: 12, right: 16, top: 26, bottom: showLegend || zoom ? 35 : 12, containLabel: true },
            xAxis: {
                ...axes, type: 'category', data: labels, boundaryGap: false,
                axisLabel: { ...axes.axisLabel, formatter: value => value.length === 10 ? value.slice(5) : value }
            },
            yAxis: unit === 'h' ? valueAxis : {
                ...valueAxis, minInterval: 1, max: unit === '%' ? 100 : undefined,
                axisLabel: { ...axes.axisLabel, formatter: unit === '%' ? '{value}%' : '{value} ' + unit }
            },
            tooltip: {
                ...tooltip, trigger: 'axis',
                formatter: points => {
                    if (!points.length) return '';
                    const active = points.filter(point => Number(point.value) > 0);
                    const rows = active.length ? active.map(point => point.marker + echarts.format.encodeHTML(point.seriesName) +
                        ' <strong>' + format(point.value) + '</strong>') : [format(0)];
                    return [echarts.format.encodeHTML(points[0].axisValueLabel), ...rows].join('<br>');
                }
            },
            dataZoom: zoom ? [
                { type: 'inside', startValue: Math.max(0, labels.length - 35) },
                { type: 'slider', height: 12, bottom: 5, borderColor: gridLine, showDetail: false, showDataShadow: false, textStyle: { color: muted } }
            ] : [],
            series
        }, datasets.some(dataset => dataset.values.some(value => value > 0)));
    }

    function bars(element, entries) {
        const sorted = [...entries].sort((a, b) => b[1] - a[1]);
        draw(element, {
            grid: { top: 12, bottom: 12, left: 10, right: 55, containLabel: true },
            xAxis: { ...valueAxis, splitNumber: 4 },
            yAxis: { ...axes, inverse: true, type: 'category', data: sorted.map(([name]) => name), axisLabel: { color: muted, width: 110, overflow: 'truncate', interval: 0 } },
            tooltip: { ...tooltip, trigger: 'axis', valueFormatter: hours },
            dataZoom: sorted.length > 7 ? [
                { type: 'slider', yAxisIndex: 0, startValue: 0, endValue: 6, width: 12,
                    right: 6, borderColor: gridLine, showDetail: false, showDataShadow: false }
            ] : [],
            series: [{
                name: '游戏时长', type: 'bar', data: sorted.map(([, value]) => value), barMaxWidth: 18,
                itemStyle: { borderRadius: [0, 8, 8, 0], color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
                    { offset: 0, color: '#947aab' }, { offset: 1, color: '#c9aed9' }
                ]) },
                label: { show: true, position: 'right', color: ink, formatter: ({ value }) => hours(value) }
            }]
        }, sorted.some(([, value]) => value > 0));
    }

    function donut(element, entries, { label, format = hours, colors = palette, legendVisible = true, allowToggle = false, animate = true, centerText, share = false } = {}) {
        const values = entries.map(([name, value]) => ({ name, value: Number(value) || 0 }));
        const total = values.reduce((sum, item) => sum + item.value, 0);
        return draw(element, {
            color: colors,
            animation: animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
            legend: { ...legend, show: legendVisible, selectedMode: allowToggle },
            tooltip: {
                ...tooltip,
                trigger: 'item',
                formatter: ({ name, value, percent }) => echarts.format.encodeHTML(name) + '<br>' + (share ? format(value) : format(value) + ' · ' + percent + '%')
            },
            title: {
                text: centerText ?? format(total), subtext: label, left: 'center', top: legendVisible ? '34%' : '39%',
                padding: 0, itemGap: 4, textStyle: { color: ink, fontSize: legendVisible ? 17 : 16 },
                subtextStyle: { color: muted, fontSize: 11 }
            },
            series: [{
                type: 'pie', center: ['50%', legendVisible ? '45%' : '50%'],
                radius: legendVisible ? ['48%', '71%'] : ['66%', '92%'],
                itemStyle: { borderRadius: 5, borderWidth: 2, borderColor: '#35303a' },
                label: { show: false }, emphasis: { scaleSize: 4 },
                stateAnimation: { duration: 170, easing: 'cubicOut' }, data: values
            }]
        }, total > 0);
    }

    function dates(count, months = false) {
        const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short' }).format(new Date());
        const date = new Date(today + 'T00:00:00Z');
        if (months) date.setUTCDate(1);
        return Array.from({ length: count }, (_, index) => {
            const current = new Date(date);
            const offset = index - count + 1;
            if (months) current.setUTCMonth(date.getUTCMonth() + offset);
            else current.setUTCDate(date.getUTCDate() + offset);
            return current.toISOString().slice(0, months ? 7 : 10);
        });
    }

    return { line, bars, donut, dates, ranks, palette, disposeWithin };
})();
