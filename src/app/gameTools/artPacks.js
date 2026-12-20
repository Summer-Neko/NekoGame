const { createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const { imageURL } = require('./artSources');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function resource(game, id, kind, pile) {
    const url = imageURL(game, id, kind, pile);
    if (!url) return null;
    const suffix = kind === 'portrait' ? (game === 'wuWa' ? '-' + pile :
        game === 'genshin' || (game === 'starRail' && id.startsWith('w_')) ? '-v2' : '-v3')
        : game === 'zzz' && /^\d+$/.test(id) ? '-crop' : '';
    return { id, kind, pile, url, name: [game, id, kind].join('-') + suffix + path.extname(url) };
}

async function plan(directory, game, data) {
    const tasks = [];
    const pack = data.pack;
    const ids = new Map();
    for (const [alias, id] of Object.entries(data.items)) {
        if (!ids.has(id) || (/[一-龥]/.test(alias) && !/[ぁ-ヿ]/.test(alias))) ids.set(id, alias);
    }
    for (const [alias, id] of Object.entries(data.weapons || {})) {
        if (!ids.has('w_' + id) || (/[一-龥]/.test(alias) && !/[ぁ-ヿ]/.test(alias))) ids.set('w_' + id, alias);
    }
    for (const [alias, id] of Object.entries(data.bangboos || {})) ids.set('b_' + id, alias);
    const names = new Set(await fs.readdir(directory).catch(() => []));
    let present = 0;
    for (const [id, alias] of ids) {
        const kinds = (id.startsWith('w_') && game !== 'silver') || id.startsWith('b_') ? ['avatar'] : ['avatar','portrait'];
        for (const kind of kinds) {
            const item = resource(game, id, kind, data.portraits?.[id]);
            if (!item) continue;
            const entry = pack?.entries?.[item.name];
            const hasMeta = Number.isSafeInteger(entry?.[0]) && entry[0] > 0 && /^[a-f0-9]{64}$/.test(entry[1]);
            if (hasMeta) [item.size, item.hash] = entry;
            // The bundled catalog may contain newer artwork than the published ZIP.
            else if (Number.isSafeInteger(data.directSizes?.[item.name]) && data.directSizes[item.name] > 0) item.size = data.directSizes[item.name];
            if (names.has(item.name)) {
                const file = path.join(directory, item.name);
                const stat = await fs.stat(file).catch(() => null);
                if (stat?.size && (!hasMeta || (stat.size === item.size && digest(await fs.readFile(file)) === item.hash))) {
                    present++;
                    continue;
                }
                item.repair = true;
            }
            item.label = (data.labels?.[id] || alias) + (kind === 'portrait' ? ' · 立绘' : '');
            tasks.push(item);
        }
    }
    const packed = tasks.filter(task => task.hash);
    const archive = !present && packed.length && /^art-[0-9.]{1,24}$/.test(pack?.tag) &&
        Number.isSafeInteger(pack.bytes) && pack.bytes > 0 && pack.bytes < 96 * 1024 ** 2 &&
        /^[a-f0-9]{64}$/.test(pack.sha256) ? pack : null;
    const unknown = tasks.filter(task => !task.size).length;
    const totalBytes = tasks.reduce((sum,t) => sum + (archive && t.hash ? 0 : t.size || 0), archive?.bytes || 0);
    return { tasks, archive, totalBytes, unknown, present };
}

async function fetchPack(url, size, tick) {
    let response;
    for (let redirects = 0; redirects < 4; redirects++) {
        const address = new URL(url);
        if (address.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com',
            'objects.githubusercontent.com'].includes(address.hostname)) throw Error('意外的下载地址');
        response = await fetch(address, { redirect:'manual', credentials:'omit', signal: AbortSignal.timeout(90000) });
        if (response.status < 300 || response.status >= 400) break;
        await response.body?.cancel();
        url = new URL(response.headers.get('location'), address).href;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > size) {
        await response.body?.cancel();
        throw Error('下载失败');
    }
    const chunks = [];
    let received = 0;
    for await (const chunk of response.body) {
        received += chunk.byteLength;
        if (received > size) throw Error('压缩包过大');
        chunks.push(chunk);
        tick(received);
    }
    return Buffer.concat(chunks);
}

async function extract(game, archive, tasks, request, tick, store) {
    const url = 'https://github.com/Summer-Neko/NekoGame-Art/releases/download/' + archive.tag + '/' + game + '.zip';
    // pack.cjs emits STORE entries in manifest order, with ASCII names and no extra fields.
    // Use these ranges for display only. Verification always uses the complete response.
    let offset = 0, footer = 22;
    const ranges = new Map();
    for (const [name, [size]] of Object.entries(archive.entries)) {
        offset += 30 + name.length;
        ranges.set(name, offset);
        offset += size;
        footer += 46 + name.length;
    }
    let last = 0;
    const bytes = await request(url, archive.bytes, received => {
        if (received < archive.bytes && Date.now() - last < 90) return;
        last = Date.now();
        if (offset + footer === archive.bytes) {
            for (const item of tasks) {
                const count = received - ranges.get(item.name);
                if (count > 0) item.progress = count >= item.size ? '待校验' : Math.floor(count / item.size * 100) + '%';
            }
        }
        tick(received);
    });
    if (bytes.length !== archive.bytes || digest(bytes) !== archive.sha256) throw Error('压缩包校验失败');
    const zip = await require('jszip').loadAsync(bytes);
    // Only read expected filenames. Never use an archive path as a local destination.
    for (const item of tasks) {
        if (!item.hash) continue;
        const entry = zip.file(item.name);
        if (!entry || item.size > 6 * 1024 ** 2) throw Error('压缩包内容不匹配');
        const image = await entry.async('nodebuffer');
        if (image.length !== item.size || digest(image) !== item.hash) throw Error('图片校验失败');
        await store(item, image);
    }
}
module.exports = { plan, resource, extract, fetchPack };
