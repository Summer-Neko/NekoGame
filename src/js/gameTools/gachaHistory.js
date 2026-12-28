// Only the pool type is consistent across games. Group by the recorded month,
// counting all pulls in the selected range even when only rare drops are shown.
function groupDrawMonths(draws, topRank, secondRank = topRank - 1) {
    const months = new Map();
    for (const draw of draws) {
        const month = draw.day?.slice(0, 7) || '';
        if (!months.has(month)) months.set(month, { total: 0, top: 0, latest: draw, oldest: draw });
        const group = months.get(month);
        group.total++;
        group.oldest = draw;
        if (draw.rank === secondRank) group.secondDrop ??= draw;
        if (draw.rank !== topRank) continue;
        group.top++;
        group.firstDrop ??= draw;
        if (draw.isStandard === false) group.featured ??= draw;
    }
    // Carry months with no top drops into the next month that has one.
    const groups = new Map();
    const keysByDraw = new Map();
    let key;
    for (const [month, stats] of months) {
        if (key && month && stats.top) {
            const [y, m] = month.split('-').map(Number);
            groups.get(key).start = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
        }
        if (key === undefined || stats.top || !month) {
            key = month;
            groups.set(key, { ...stats, start: month });
        } else {
            const current = groups.get(key);
            current.total += stats.total;
            current.oldest = stats.oldest;
            current.start = month;
        }
        stats.key = key;
    }
    for (const draw of draws) keysByDraw.set(draw, months.get(draw.day?.slice(0, 7) || '').key);
    groups.keysByDraw = keysByDraw;
    return groups;
}

function monthLabel(start, end) {
    if (!end) return '日期未知';
    const full = month => month.replace('-', ' 年 ') + ' 月';
    if (!start || start === end) return full(end);
    if (start.slice(0, 4) === end.slice(0, 4)) return start.replace('-', ' 年 ') + '–' + end.slice(5) + ' 月';
    return full(start) + ' – ' + full(end);
}

function moveTab(button) {
    const rail = button.parentElement;
    rail.classList.add('moving-tabs');
    rail.style.setProperty('--tab-left', button.offsetLeft + 'px');
    rail.style.setProperty('--tab-width', button.offsetWidth + 'px');
}

function createGachaHistory(panel, card) {
    const history = panel.querySelector('.pool-history');
    const rows = history.querySelector('.pool-history-rows');
    const status = history.querySelector('.pool-history-status');
    const options = [...history.querySelectorAll('[data-history]')];
    const months = groupDrawMonths(card.filtered, card.topRank, card.levels[1]?.[0]);
    const hard = gachaPityRules[card.game]?.[card.silverDef?.name || card.name]?.hard || 90;
    let records, first, rendered, lastMonth;
    const zoom = history.querySelector('.history-zoom');
    const heading = history.querySelector('h4');
    const dialog = document.createElement('dialog');
    dialog.className = 'history-focus';
    dialog.setAttribute('aria-label', card.name + '抽卡记录');
    panel.append(dialog);
    dialog.dataset.locked = 'custom';
    const slot = document.createElement('div');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let motion, original;
    function labelZoom(open) {
        const title = open ? '收起记录' : '放大记录';
        zoom.title = title;
        zoom.setAttribute('aria-label', title);
        zoom.setAttribute('aria-pressed', String(open));
        heading.textContent = open ? card.name + ' · 抽卡记录' : '抽卡记录';
        moveTab(options.find(option => option.dataset.history === card.mode));
        if (open || !dialog.open) zoom.focus({ preventScroll: true });
    }
    function restore(offset = original?.offset || 0) {
        if (!slot.isConnected) return;
        if (original.mode === card.mode && original.expandedOffset === offset) offset = original.offset;
        slot.replaceWith(history);
        rows.scrollTop = offset;
        labelZoom(false);
    }
    function visibleRows() {
        const view = rows.getBoundingClientRect();
        const visible = new Map();
        for (const node of rows.children) {
            if (node.hidden) continue;
            const rect = node.getBoundingClientRect();
            if (rect.bottom <= view.top) continue;
            if (rect.top >= view.bottom) break;
            visible.set(node, rect);
        }
        return visible;
    }
    // Only snapshot visible rows, even after scrolling through a long history.
    function visibleSlice(visible = visibleRows()) {
        const view = rows.getBoundingClientRect();
        const slice = rows.cloneNode(false);
        slice.inert = true;
        slice.setAttribute('aria-hidden', 'true');
        for (const [node, rect] of visible) {
            const item = node.cloneNode(true);
            if (!slice.childElementCount) item.style.marginTop = (rect.top - view.top) + 'px';
            slice.append(item);
        }
        return slice;
    }
    function moveHistory(open) {
        if (dialog.hasAttribute('data-closing') || open === dialog.open) return;
        const offset = rows.scrollTop;
        const start = (open ? history : dialog).getBoundingClientRect();
        motion?.cancel();
        if (open) {
            slot.style.minHeight = start.height + 'px';
            history.replaceWith(slot);
            dialog.append(history);
            dialog.showModal();
            rows.scrollTop = offset;
            labelZoom(true);
            original = { offset, expandedOffset:rows.scrollTop, mode:card.mode };
        } else {
            dialog.dataset.closing = '';
        }
        const full = dialog.getBoundingClientRect();
        if (!open && !reduced.matches) {
            const copy = history.cloneNode(false);
            copy.inert = true;
            copy.setAttribute('aria-hidden', 'true');
            copy.append(history.firstElementChild.cloneNode(true), visibleSlice(), status.cloneNode(true));
            dialog.replaceChildren(copy);
            restore(offset);
        }
        const end = open ? full : history.getBoundingClientRect();
        const finish = () => {
            motion = null;
            if (!open) {
                dialog.close();
                delete dialog.dataset.closing;
                restore(offset);
                dialog.replaceChildren();
                zoom.focus({preventScroll:true});
            }
        };
        if (reduced.matches || !full.width || !full.height) return finish();
        const frame = rect => ({
            transform: `translate(${rect.left - full.left}px,${rect.top - full.top}px) scale(${rect.width/full.width},${rect.height/full.height})`
        });
        const frames = [frame(start), frame(end)];
        if (!open) {
            // Match the last frame to the real card, including fractional DPI offsets.
            frames[0].opacity = 1;
            frames[1].opacity = 0;
            frames.splice(1, 0, {offset:.75, opacity:1});
        }
        motion = dialog.animate(frames, {
            duration: open ? 300 : 240, easing: 'cubic-bezier(.2,.76,.22,1)', fill: 'both'
        });
        motion.onfinish = event => {
            if (motion !== event.target) return;
            motion.cancel();
            finish();
        };
    }
    zoom.onclick = () => moveHistory(!dialog.open);
    dialog.oncancel = event => { event.preventDefault(); moveHistory(false); };
    dialog.onclose = () => { if (!dialog.open) restore(); };
    dialog.onclick = event => { if (event.target === dialog) moveHistory(false); };

    function part(tag, cls, text) {
        const element = document.createElement(tag);
        element.className = cls;
        element.textContent = text;
        return element;
    }

    function addPortrait(banner, draw) {
        const art = drawArt.banner(card.game, draw);
        if (!art) return;
        const frame = part('span', 'draw-frame', '');
        frame.append(art);
        banner.append(frame);
    }

    function monthHeader(month) {
        const { latest, oldest, top, total, featured, firstDrop, secondDrop } = months.get(month);
        const banner = part('div', 'draw-month', '');
        const title = monthLabel(months.get(month).start, month);
        banner.append(part('strong', '', title));
        const info = ['合计 ' + total + ' 抽', card.levels[0][1] + ' × ' + top];
        banner.append(part('span', '', info.join('   ·   ')));
        if (month) banner.title = oldest.day + ' 至 ' + latest.day + ' 的记录';
        addPortrait(banner, featured || firstDrop || secondDrop);
        return banner;
    }

    function makeRow(draw, flat = false) {
        const index = card.levels.findIndex(([level]) => draw.rank === level);
        const label = card.levels[index]?.[1] || '—';
        const name = part('strong', 'pool-history-name', draw.record.name || '未知物品');
        name.title = name.textContent;
        const result = part('span', 'pool-history-result', '');
        const top = index === 0;
        const missed = top && outcomeLabel(card, draw) === '歪';
        if (top) {
            const gap = draw.interval ?? (card.draws.length - draw.index);
            const fraction = Math.min(1, gap / hard);
            const luck = fraction <= .39 ? 'early' : fraction >= .73 ? 'late' : 'normal';
            const bar = part('strong', 'draw-meter', gap + ' 抽');
            bar.style.setProperty('--fraction', fraction);
            bar.title = draw.interval == null ? '首次出货只知道已导入的抽数下限' : '距上次' + label + '的抽数';
            result.dataset.luck = luck;
            result.append(bar);
            if (fraction <= .2 || fraction >= .85)
                result.append(part('span', 'draw-luck', fraction <= .2 ? '超欧' : '超非'));
            if (missed) {
                const stamp = part('span', 'draw-stamp', '歪');
                stamp.title = card.silverDef ? '非 UP 五星，不重置 UP 保底' : '按常驻名单判断';
                result.append(stamp);
            }
        } else if (index === 1 && draw.interval != null) {
            result.append(part('strong', '', draw.interval + ' 抽'));
        }
        if (flat) {
            const banner = part('div', 'pool-history-row draw-hit draw-banner', '');
            banner.append(name, result);
            addPortrait(banner, draw);
            return banner;
        }
        const row = document.createElement('details');
        row.className = top ? 'pool-history-row draw-hit' : 'pool-history-row';
        const header = document.createElement('summary');
        const rank = part('span', 'pool-history-rank', label);
        rank.style.color = NekoCharts.ranks[index] || 'inherit';
        const avatar = drawArt.avatar(card.game, draw);
        if (avatar) rank.append(avatar);
        header.append(rank, name, result);
        const fields = [draw.record.timestamp || draw.record.time || '—', draw.record.item_type, label];
        if (draw.interval != null && index <= 1) fields.push('距上次同稀有度 ' + draw.interval + ' 抽');
        row.append(header, part('div', 'pool-record-detail', fields.filter(Boolean).join(' · ')));
        let motion;
        header.onclick = event => {
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            event.preventDefault();
            const opening = !row.open || row.dataset.closing === 'true';
            const from = row.getBoundingClientRect().height;
            if (motion) { motion.onfinish = null; motion.cancel(); }
            row.open = true;
            row.dataset.closing = String(!opening);
            const to = opening ? row.getBoundingClientRect().height : header.getBoundingClientRect().height + 1;
            motion = row.animate([{height: from+'px'}, {height: to+'px'}], {duration: 180, easing:'ease-out'});
            motion.onfinish = () => { row.open = opening; delete row.dataset.closing; };
        };
        return row;
    }

    const detailRows = new Map();
    const topRows = new Map();
    let nodes;
    const banners = new Map();
    function loadNext(count = 32) {
        const batch = records.slice(rendered, rendered + count);
        if (!batch.length) return;
        for (const draw of batch) {
            if (card.mode !== 'top') {
                const month = months.keysByDraw.get(draw);
                if (month !== lastMonth) {
                    if (!banners.has(month)) banners.set(month, monthHeader(month));
                    place(banners.get(month));
                    lastMonth = month;
                }
            }
            let row = nodes.get(draw);
            if (!row) {
                row = makeRow(draw, card.mode === 'top');
                nodes.set(draw, row);
                row.dataset.drawIndex = draw.index;
            }
            place(row);
        }
        rendered += batch.length;
        status.textContent = first > 0 ? '上下滚动查看更多' : rendered < records.length ? '向下滚动查看更多' : '已显示全部 ' + records.length.toLocaleString('zh-CN') + ' 条';
    }

    let cursor;
    function place(node) {
        const next = cursor ? cursor.nextSibling : rows.firstChild;
        if (node !== next) rows.insertBefore(node, next);
        node.hidden = false;
        cursor = node;
    }

    function selectMode(animate = false) {
        history.querySelector('.history-outgoing')?.remove();
        const before = animate ? visibleRows() : new Map();
        const flat = card.mode === 'top';
        const switchingLayout = animate && !reduced.matches && flat !== (nodes === topRows);
        if (switchingLayout) {
            const slice = visibleSlice(before);
            slice.classList.add('history-outgoing');
            slice.style.top = rows.offsetTop + 'px';
            slice.style.width = rows.offsetWidth + 'px';
            slice.style.height = rows.clientHeight + 'px';
            history.append(slice);
            slice.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out' })
                .onfinish = () => slice.remove();
        }
        nodes = flat ? topRows : detailRows;
        records = card.mode === 'all' ? card.filtered : card.stats.top;
        // Ignore a clipped edge of the preceding row when switching between row heights.
        const view = rows.getBoundingClientRect();
        const visible = [...before.keys()].filter(el => {
            const box = before.get(el);
            return el.matches('.pool-history-row') && box.top + box.height / 2 >= view.top && box.top + box.height / 2 < view.bottom;
        });
        const anchor = rows.scrollTop > 50 && (visible.find(el => el.classList.contains('draw-hit')) || visible[0]);
        const position = anchor ? records.findIndex(draw => draw.index >= Number(anchor.dataset.drawIndex)) : 0;
        const at = position < 0 ? Math.max(0, records.length - 1) : position;
        first = rendered = Math.max(0, at - 10);
        cursor = lastMonth = undefined;
        for (const el of rows.children) el.hidden = true;
        rows.scrollTop = 0;
        options.forEach(option => option.setAttribute('aria-pressed', String(option.dataset.history === card.mode)));
        moveTab(options.find(option => option.dataset.history === card.mode));
        status.textContent = records.length ? '' : '这段时间没有' + (card.mode === 'all' ? '抽卡' : card.levels[0][1]) + '记录';
        loadNext();
        const target = nodes.get(records[at]);
        if (anchor && target) rows.scrollTop += target.getBoundingClientRect().top - before.get(anchor).top;
        if (animate && !reduced.matches) {
            let i = 0;
            for (const [row, rect] of visibleRows()) {
                const delta = before.has(row) ? before.get(row).top - rect.top : flat ? 12 : -10;
                row.animate([{ opacity: before.has(row) ? 1 : 0, transform: 'translateY(' + delta + 'px)' },
                    { opacity: 1, transform: 'translateY(0)' }], { duration: 260, delay: Math.min(i++ * 10, 80), easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
            }
        }
    }
    rows.addEventListener('scroll', () => {
        if (first > 0 && rows.scrollTop <= 72) {
            const anchor = nodes.get(records[first]);
            const y = anchor.getBoundingClientRect().top;
            const end = first, previousEnd = rendered;
            first = rendered = Math.max(0, first - 32);
            const tail = cursor, oldEnd = records.length;
            const last = lastMonth;
            cursor = lastMonth = undefined;
            loadNext(end - first);
            cursor = tail;
            lastMonth = last;
            rendered = previousEnd;
            rows.scrollTop += anchor.getBoundingClientRect().top - y;
            status.textContent = first ? '上下滚动查看更多' : rendered < oldEnd ? '向下滚动查看更多' : '已显示全部 ' + oldEnd + ' 条';
        }
        if (rows.scrollTop + rows.clientHeight >= rows.scrollHeight - 72) loadNext();
    }, { passive: true });
    options.forEach(option => option.onclick = () => {
        if (card.mode === option.dataset.history) return;
        card.mode = option.dataset.history;
        selectMode(true);
    });
    history.querySelector('.history-share').onclick = () => {
        const mode = options.find(option => option.dataset.history === card.mode).textContent;
        previewHistory(card, months, records, { monthHeader, makeRow, mode });
    };
    selectMode();
}
