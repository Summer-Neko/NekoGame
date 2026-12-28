// All rows come from the selected time range, independent of list virtualization.
function historySheets(records, months, topRank = 5, flat = false) {
    const pages = [];
    let page, previous;
    for (const draw of records) {
        const key = flat ? null : months.keysByDraw.get(draw);
        const size = flat ? 64 : draw.rank === topRank ? 48 : 42;
        const spacing = flat ? 8 : key !== previous ? 64 : 0;
        if (!page || page.height + size + spacing > 7400) {
            page = { height: 0, rows: [] };
            pages.push(page);
        }
        if (flat) {
            if (page.rows.length) page.height += spacing;
        } else if (key !== previous || !page.rows.length) {
            if (page.rows.length) page.height += 10;
            page.rows.push({ key, y:page.height, size:54 });
            page.height += 54;
        }
        page.rows.push({ draw, y:page.height, size });
        page.height += size;
        previous = key;
    }
    return pages;
}

// Share header: UP pools show average pulls per UP; pools without UP show
// average pulls per top rarity (S for ZZZ, 五星 / 四星 for other games).
function shareAverage(card) {
    const label = card.levels?.[0]?.[1] || '最高稀有度';
    const featured = Boolean(card.featured || card.silverDef?.hasUp);
    return featured
        ? { label: '平均UP', value: card.stats?.averageFeatured }
        : { label: '平均' + label, value: card.stats?.average };
}

function previewHistory(card, months, rows, templates) {
    if (!rows.length) return animationMessage(false, '当前筛选没有可分享的记录');
    const mode = templates.mode;
    const flat = card.mode === 'top';
    const sheets = historySheets(rows, months, card.levels[0][0], flat);
    const dialog = document.createElement('dialog');
    dialog.className = 'neko-dialog share-sheet';
    dialog.setAttribute('aria-label', '抽卡分析分享预览');
    dialog.innerHTML = `<h2>抽卡分析 · 分享预览</h2><p></p><div class="share-preview"></div>
        <footer><output></output><button>上一张</button><button>下一张</button>
        <button>关闭</button><button title="将当前分享图复制到剪贴板">复制图片</button><button class="primary">保存图片</button></footer>`;
    const [prev, next, close, copy, save] = dialog.querySelectorAll('button');
    const output = dialog.querySelector('output');
    const preview = dialog.querySelector('.share-preview');
    const title = (Companion.games[card.game] || '千星奇域') + '  /  ' + card.name;
    const accent = getComputedStyle(card.panel).getPropertyValue('--surface-accent').trim() || '#d9bcee';
    dialog.querySelector('p').textContent = mode + ' · 共 ' + rows.length + ' 条，已隐藏 UID' +
        (sheets.length > 1 ? '，共 ' + sheets.length + ' 张图片' : '');
    if (sheets.length > 1) {
        copy.textContent = '复制当前图';
        save.textContent = '全部保存';
    }
    document.body.append(dialog);
    dialog.showModal();
    // Use the exact same markup and styles as the live list. Keep the export
    // detached so it never changes scrolling, expands a row or reveals a UID.
    const pictures = new Map();
    const theme = getComputedStyle(card.panel);
    const historyCSS = [...document.adoptedStyleSheets].flatMap(sheet => [...sheet.cssRules])
        .filter(rule => /\.(?:pool-history-|draw-|pool-record-detail)/.test(rule.selectorText || ''))
        .map(rule => rule.cssText).join('\n');
    const width = 568;
    const font = theme.fontFamily;
    const colors = ['--surface-accent','--text-primary','--text-secondary']
        .map(key => key + ':' + theme.getPropertyValue(key)).join(';');
    let index = 0, busy = false, revision = 0;
    async function inlinePicture(img) {
        img.exporting = true;
        await img.reloadArt();
        if (!img.src) return img.remove();
        const key = img.src + '/' + img.className.split(' ')[0];
        if (!pictures.has(key)) pictures.set(key, (async () => {
            await img.decode();
            const canvas = document.createElement('canvas');
            const maxHeight = img.classList.contains('draw-portrait') ? parseFloat(img.style.height) * 2 : 108;
            canvas.height = Math.min(maxHeight, img.naturalHeight);
            canvas.width = Math.round(canvas.height * img.naturalWidth / img.naturalHeight);
            canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
            return canvas.toDataURL('image/webp',.94);
        })());
        img.src = await pictures.get(key);
        img.classList.add('ready');
    }
    async function render(number, progress) {
        const sheet = sheets[number];
        const body = document.createElement('div');
        body.style.cssText = colors + ';width:' + width + 'px;font-family:' + font;
        const style = document.createElement('style');
        // SVG renders at a different pixel ratio than the Electron window. A rounded
        // 1px border on every row used to drift by several lines on long exports.
        style.textContent = historyCSS + `
            * { transition:none!important; animation:none!important; box-sizing:border-box }
            .pool-history-rows {height:auto;min-height:0;max-height:none;overflow:visible;scrollbar-gutter:auto;padding:0;margin:0;line-height:16px}
            .draw-month {line-height:15px;align-content:center;margin:0}
            .draw-month strong {line-height:18px}
            .pool-history-row:not(.draw-banner) {border:none;box-shadow:inset 0 -1px rgba(233,220,242,.105)}
            .pool-history-row > summary {height:100%}
            .draw-stamp {box-sizing:content-box}
        `;
        const list = document.createElement('div');
        list.className = 'pool-history-rows';
        body.append(style,list);
        const images = [];
        let completed = 0;
        const height = sheet.height;
        list.style.position = 'relative';
        list.style.height = height + 'px';
        for (const {key, draw, y, size} of sheet.rows) {
            const row = draw ? templates.makeRow(draw, flat) : templates.monthHeader(key);
            Object.assign(row.style, {position:'absolute', top:y+'px', width:'100%', height:size+'px', margin:'0'});
            row.querySelector('.pool-record-detail')?.remove();
            for (const img of row.querySelectorAll('img')) images.push(inlinePicture(img).catch(() => img.remove())
                .finally(() => progress?.(++completed, images.length)));
            list.append(row);
        }
        await Promise.all(images);
        const markup = new XMLSerializer().serializeToString(body);
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width*2 + '" height="' + height*2 +
            '" viewBox="0 0 ' + width + ' ' + height + '"><foreignObject width="100%" height="100%">' +
            markup + '</foreignObject></svg>';
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await img.decode();
        const canvas = document.createElement('canvas');
        const h = height + 140;
        canvas.width = (width + 40)*2;
        canvas.height = h*2;
        const ctx = canvas.getContext('2d');
        ctx.scale(2,2);
        ctx.fillStyle = '#323037';
        ctx.fillRect(0,0,width+40,h);
        ctx.drawImage(img,20,102,width,height);
        ctx.fillStyle = accent;
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText('NEKO GAME     /     ' + mode, 22, 26);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 22px sans-serif';
        ctx.fillText(title,22,57,width);
        const days = card.filtered;
        const span = (days.at(-1)?.day || '') + ' — ' + (days[0]?.day || '');
        const average = shareAverage(card);
        const averageText = average.label + ' '
            + (average.value == null ? '—' : average.value.toFixed(2)) + ' 抽';
        ctx.fillStyle = '#d2cdde';
        ctx.font = '13px sans-serif';
        ctx.fillText(span + '     ·     ' + days.length + ' 抽     ·     ' + card.levels[0][1]
            + ' × ' + card.stats.top.length + '     ·     ' + averageText,22,83,width - 24);
        ctx.fillText((number+1) + ' / ' + sheets.length,width-26,h-13);
        return canvas;
    }
    async function show(n) {
        const current = ++revision;
        index = n;
        prev.hidden = next.hidden = sheets.length === 1;
        prev.disabled = n <= 0;
        next.disabled = n >= sheets.length - 1;
        copy.disabled = save.disabled = true;
        output.textContent = '生成预览…';
        const loader = document.createElement('div');
        loader.className = 'share-loader';
        loader.innerHTML = '<i></i><span>正在排版抽卡记录…</span>';
        preview.replaceChildren(loader);
        preview.scrollTop = 0;
        let canvas;
        try {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            if (!dialog.open || revision !== current) return;
            canvas = await render(n, (done, total) => {
                loader.lastChild.textContent = done === total ? '正在生成图片…' : '准备图片 ' + done + ' / ' + total;
            });
        } catch {
            if (current === revision) {
                loader.textContent = '预览生成失败，请稍后重试';
                output.textContent = '';
            }
            return;
        }
        if (!dialog.open || revision !== current) return;
        preview.replaceChildren(canvas);
        preview.scrollTop = 0;
        output.textContent = (n + 1) + ' / ' + sheets.length;
        copy.disabled = save.disabled = false;
    }
    prev.onclick = () => show(index - 1);
    next.onclick = () => show(index + 1);
    close.onclick = () => dismissDialog(dialog);
    dialog.addEventListener('cancel', event => { if (!busy) dismissDialog(dialog); event.preventDefault(); });
    dialog.dataset.locked = 'custom';
    dialog.onclose = () => { revision++; pictures.clear(); dialog.remove(); };
    function png(canvas) {
        return new Promise((resolve, reject) => canvas.toBlob(
            blob => blob ? resolve(blob) : reject(Error('图片生成失败')), 'image/png'));
    }
    function setBusy(value) {
        busy = copy.disabled = save.disabled = close.disabled = value;
        prev.disabled = busy || index === 0;
        next.disabled = busy || index === sheets.length - 1;
    }
    copy.onclick = async () => {
        setBusy(true);
        output.textContent = '正在复制…';
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(preview.firstElementChild) })]);
            output.textContent = sheets.length > 1 ? (index + 1) + ' / ' + sheets.length + ' · 已复制' : '已复制，可直接粘贴';
        } catch {
            output.textContent = '复制失败，请重试';
        } finally {
            setBusy(false);
        }
    };
    save.onclick = async () => {
        setBusy(true);
        const api = window.electronAPI;
        try {
            if (!await api.invoke('history-save-start', sheets.length)) return;
            for (let i = 0; i < sheets.length; i++) {
                output.textContent = '保存 ' + (i + 1) + ' / ' + sheets.length;
                const canvas = i === index ? preview.firstElementChild : await render(i);
                const blob = await png(canvas);
                await api.invoke('history-save-page', i, new Uint8Array(await blob.arrayBuffer()));
            }
            dismissDialog(dialog);
            animationMessage(true, '已保存 ' + sheets.length + ' 张分享图');
        } catch {
            dialog.querySelector('p').textContent = '保存未完成，请检查目标位置和可用空间后重试。';
        } finally {
            await api.invoke('history-save-end').catch(() => {});
            setBusy(false);
            output.textContent = (index + 1) + ' / ' + sheets.length;
        }
    };
    show(0);
}
