const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createArtCache } = require('../src/app/gameTools/artCache');
const { imageURL, fetchIndex, findCharacter, framing } = require('../src/app/gameTools/artSources');

const source = name => fs.readFileSync(path.join(__dirname, '../src/js/gameTools', name + '.js'), 'utf8');
const json = value => Buffer.from(JSON.stringify(value));
function temp(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neko-art-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

test('only visible supported drops request art and headers reuse the same asset', async () => {
    const calls = [];
    const api = { invoke: async (...args) => { calls.push(args); const url = 'file:///cache/art.webp'; return args[3] === 'banner' ? { url, focus: [50, 35, 250] } : url; } };
    const art = vm.runInNewContext(source('gachaArt') + '\ndrawArt', {
        window: { electronAPI: api }, Image: class { isConnected = true; style = {}; },
        IntersectionObserver: class {
            constructor(fn) { this.fn = fn; }
            observe(img) { img.show = () => this.fn([{ isIntersecting: true }]); }
            disconnect() {}
        }
    });
    const sample = { rank: 4, record: { name: '星见雅', uid: 'secret' } };
    assert.equal(art.avatar('silver', sample), null);
    assert.equal(art.avatar('zzz', { ...sample, rank: 3 }), null);
    const avatar = art.avatar('zzz', sample);
    const banner = art.banner('zzz', sample);
    assert.equal(calls.length, 0);
    await avatar.show();
    await banner.show();
    assert.equal(avatar.src, banner.src);
    assert.equal(banner.style.height, '250px');
    assert.deepEqual(calls, ['avatar', 'banner'].map(kind => ['gacha-art', 'zzz', '星见雅', kind]));
});

test('only trusted template IDs are used for public image URLs', async () => {
    const index = await fetchIndex('genshin', async () => json({ items: { 神里绫华: 'Ayaka' } }));
    assert.match(imageURL('genshin', index.items['神里绫华'], 'portrait'), /UI_Gacha_AvatarIcon_Ayaka.webp$/);
    await assert.rejects(fetchIndex('genshin', async () => json({ items: { bad: '../foo' } })));
    assert.equal(imageURL('zzz', '../foo', 'portrait'), null);
    assert.equal(imageURL('genshin', 'https://x', 'avatar'), null);
    assert.equal(imageURL('starRail', '1308', '../avatar'), null);
});

test('parallel alias requests share downloads, use disk offline and discover new names after expiry', async t => {
    const dir = temp(t);
    let count = 0, time = Date.now();
    const request = async url => {
        count++;
        if (url.endsWith('.json')) return json({ items: {
            ...require('../src/app/gameTools/catalog/zzz.json').items, ...(count > 2 ? { 新角色: '16' } : {})
        } });
        return Buffer.from('RIFF0000WEBP');
    };
    const cache = createArtCache(dir, request, () => time);
    const [a, b] = await Promise.all(['星见雅', '雅'].map(name => cache('zzz', name, 'avatar')));
    assert.match(a, /zzz-13-avatar-crop\.webp$/);
    assert.equal(a, b);
    assert.equal(count, 2);
    await cache('zzz', '新角色', 'avatar'); // await the first background refresh
    const offline = createArtCache(dir, async () => { count++; throw Error(); });
    assert.equal(await offline('zzz', '雅', 'avatar'), a);
    assert.equal(await cache('zzz', '新角色', 'avatar'), null);
    assert.equal(count, 2);
    time += 86400001;
    assert.match(await cache('zzz', '新角色', 'avatar'), /zzz-16-avatar-crop\.webp$/);
    assert.equal(count, 4);
});

test('invalid images and untrusted parameters fail closed without repeated network retries', async t => {
    const dir = temp(t);
    let count = 0;
    const cache = createArtCache(dir, async url => {
        count++;
        return url.endsWith('.json') ? json(require('../src/app/gameTools/catalog/starRail.json')) : Buffer.from('<html>');
    });
    assert.equal(await cache('../starRail', '黄泉', 'avatar'), null);
    assert.equal(await cache('starRail', '黄泉', 'avatar'), null);
    assert.equal(await cache('starRail', '黄泉', 'avatar'), null);
    await cache('starRail', '未知', 'avatar');
    assert.equal(count, 2);
    assert.deepEqual(fs.readdirSync(dir), ['starRail']);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'starRail')), ['starRail.json']);
});

test('month summaries count low ranks and keep featured artwork separate from the most recent drop', () => {
    const group = vm.runInNewContext(source('gachaHistory') + '\ngroupDrawMonths');
    const rows = [
        { day: '2026-12-08', index: 2, rank: 3 },
        { day: '2026-12-07', index: 3, rank: 5, isStandard: true },
        { day: '2026-12-06', index: 4, rank: 5, isStandard: false },
        { day: '2026-11-30', index: 5, rank: 4 }
    ];
    const months = group(rows, 5);
    assert.equal(months.size, 1);
    const december = months.get('2026-12');
    assert.equal(december.total, 4);
    assert.equal(december.start, '2026-11');
    assert.equal(december.top, 2);
    assert.equal(december.firstDrop.index - december.latest.index, 1);
    assert.equal(december.featured, rows[2]);
});

test('a month without a top-rarity drop uses its newest four-star as the banner fallback', () => {
    const { groupDrawMonths } = vm.runInNewContext(source('gachaHistory') + '\n({groupDrawMonths})');
    const rows = [
        { day: '2026-12-08', index: 0, rank: 4, isStandard: false, record: { name: '四星新' } },
        { day: '2026-12-07', index: 1, rank: 3, record: { name: '三星' } },
        { day: '2026-12-05', index: 2, rank: 4, isStandard: false, record: { name: '四星旧' } },
        { day: '2026-11-20', index: 3, rank: 5, isStandard: false, record: { name: '五星' } }
    ];
    const months = groupDrawMonths(rows, 5, 4);
    const december = months.get('2026-12');
    assert.equal(december.top, 0);
    assert.equal(december.firstDrop, undefined);
    assert.equal(december.featured, undefined);
    assert.equal(december.secondDrop.record.name, '四星新');
    assert.equal(months.get('2026-11').firstDrop.record.name, '五星');
    const zzz = groupDrawMonths([
        { day: '2026-12-08', index: 0, rank: 3, record: { name: 'A级' } }
    ], 4, 3);
    assert.equal(zzz.get('2026-12').secondDrop.record.name, 'A级');
});

test('bundled catalog supports traditional Chinese, English and title aliases', () => {
    for (const [game, aliases, id] of [
        ['genshin', ['神里綾華', 'kamisato ayaka'], 'Ayaka'],
        ['starRail', ['黃泉', 'Acheron'], '1308'],
        ['zzz', ['星見雅', 'Hoshimi Miyabi'], '13'],
        ['wuWa', ['今汐', 'Jinhsi'], '24_UI'],
        ['silver', ['灰姑娘', 'Cinderella', '厄什栗·灰姑娘'], '1501']
    ]) {
        const data = require('../src/app/gameTools/catalog/' + game + '.json');
        for (const alias of aliases) assert.equal(findCharacter(data, alias), id);
    }
    assert.equal(findCharacter({ items: { 'A B': '1', 'A-B': '2' } }, 'ab'), null);
    assert.equal(imageURL('wuWa', '24_UI', 'portrait', '../bad'), null);
    assert.deepEqual(framing('genshin', [0, -2, 99999]), [50, 32, 540]);
});

test('Star Rail keeps avatar crops independent of new portrait framing', () => {
    const data = require('../src/app/gameTools/catalog/starRail.json');
    assert.deepEqual(data.focus['1501'], [50, 75, 190]); // 火花
    assert.deepEqual(data.focus.p_1501, [52, 42, 320]);
    assert.deepEqual(data.focus['1321'], [50, 58, 190]); // 大丽花
    assert.deepEqual(data.focus['1401'], [50, 50, 190]); // 大黑塔
    assert.deepEqual(data.focus['1407'], [50, 50, 190]); // 遐蝶
    assert.deepEqual(data.focus['1502'], [50, 50, 190]); // 爻光
    assert.deepEqual(data.focus['1504'], [50, 53, 190]); // 不死途
    assert.deepEqual(data.focus['1506'], [50, 58, 190]); // 银狼LV.999
});

test('monthly banners use independent portraits even with a cached avatar-only index', async t => {
    for (const [game, name, id, source] of [
        ['starRail', '黄泉', '1308', '/image/character_preview/1308.png'],
        ['zzz', '星见雅', '13', '/IconRole13.webp'],
        ['silver', '灰姑娘', '1501', '/TransparentIllustration/T_TransparentIllustration_1501.webp']
    ]) {
        const dir = temp(t);
        const seed = require('../src/app/gameTools/catalog/' + game + '.json');
        const old = {...seed, schema: 3, time: Date.now(), focus: {[id]: [40,45,190]}};
        fs.writeFileSync(path.join(dir, game + '.json'), json(old));
        const calls = [];
        const cache = createArtCache(dir, async url => {
            calls.push(url);
            return game === 'starRail' ? Buffer.from('89504e470d0a1a0a','hex') : Buffer.from('RIFF0000WEBP');
        });
        const icon = await cache(game, name, 'avatar');
        const banner = await cache(game, name, 'banner');
        assert.notEqual(icon, banner.url);
        assert.ok(calls[1].endsWith(source));
        assert.ok(banner.url.includes('-portrait-v3.'));
        assert.deepEqual(banner.focus, seed.focus['p_' + id]);
        const offline = createArtCache(dir, async () => { throw Error('offline'); });
        assert.deepEqual(await offline(game, name, 'banner'), banner);
        fs.unlinkSync(require('node:url').fileURLToPath(banner.url));
        assert.deepEqual(await offline(game, name, 'banner'), {url: icon, fallback: true, focus:[40,45,190]});
    }
});

test('portrait failure falls back to the local avatar and a safe crop', async t => {
    const cache = createArtCache(temp(t), async url => {
        if (!url.includes('UI_AvatarIcon_Ayaka.webp')) throw Error('missing');
        return Buffer.from('RIFF0000WEBP');
    });
    const result = await cache('genshin', '神里綾華', 'banner');
    assert.match(result.url, /Ayaka-avatar.webp$/);
    assert.deepEqual(result.focus, [50, 42, 156]);
});

test('bulk sync shares work and only re-downloads missing files, even after a year', async t => {
    const dir = temp(t);
    let clock = Date.now(), pictures = 0;
    const request = async url => {
        if (url.endsWith('.json')) return json({...require('../src/app/gameTools/catalog/zzz.json'), pack: null});
        assert.match(url, /IconRole(?:Crop)?\d+\.webp$|Weapon_|BangbooGarageRole/);
        pictures++;
        return Buffer.from('RIFF0000WEBP');
    };
    const cache = createArtCache(dir, request, () => clock);
    const job = cache.update('zzz');
    assert.equal(job, cache.update('zzz'));
    const first = await job;
    assert.equal(first.failed, 0);
    assert.equal(first.total, pictures);
    clock += 365 * 86400000;
    const restarted = createArtCache(dir, request, () => clock);
    await restarted.update('zzz');
    assert.equal(pictures, first.total);
    const file = path.join(dir, 'zzz', 'zzz-13-avatar-crop.webp');
    fs.unlinkSync(file);
    await restarted.update('zzz');
    assert.equal(pictures, first.total + 1);
    assert.ok(fs.existsSync(file));
});

test('months after a drop roll into the next hit across year boundaries', () => {
    const {groupDrawMonths, monthLabel} = vm.runInNewContext(source('gachaHistory') + '\n({groupDrawMonths, monthLabel})');
    const rows = [
        { day: '2026-02-16', rank: 5 }, { day: '2026-01-18', rank: 4 },
        { day: '2025-11-02', rank: 5 }, { day: '2025-09-09', rank: 5 }
    ];
    const groups = groupDrawMonths(rows, 5);
    assert.equal(groups.get('2026-02').total, 2);
    assert.equal(groups.get('2026-02').start, '2025-12');
    assert.equal(groups.get('2025-11').start, '2025-10');
    assert.equal(monthLabel('2025-10','2025-11'), '2025 年 10–11 月');
    assert.equal(groups.keysByDraw.get(rows[1]), '2026-02');
});

test('all selected records are exported in order with bounded canvas height', () => {
    const {groupDrawMonths, historySheets} = vm.runInNewContext(source('gachaHistory') + source('shareHistory') +
        '\n({groupDrawMonths, historySheets})');
    const rows = Array.from({length: 3654}, (_, index) => ({ index, day: '2026-09-01', rank: index % 80 ? 3 : 5 }));
    const months = groupDrawMonths(rows, 5);
    for (const selected of [rows, rows.filter(item => item.rank === 5)]) {
        const sheets = historySheets(selected, months);
        assert.ok(sheets.every(sheet => sheet.height <= 7400 && sheet.rows[0].key));
        for (const sheet of sheets) {
            const end = sheet.rows.at(-1);
            assert.equal(end.y + end.size, sheet.height);
            assert.equal(sheet.rows[0].y, 0);
            assert.ok(end.draw);
        }
        const output = Array.from(sheets).flatMap(page => page.rows.filter(row => row.draw).map(row => row.draw));
        assert.deepEqual(output, selected);
    }
});

test('top-rarity shares paginate banners without month headers or trailing gaps', () => {
    const {groupDrawMonths, historySheets} = vm.runInNewContext(source('gachaHistory') + source('shareHistory') +
        '\n({groupDrawMonths, historySheets})');
    const rows = Array.from({length: 211}, (_, index) => ({
        index, day: index < 80 ? '2026-10-01' : '2026-09-01', rank: 4
    }));
    const pages = historySheets(rows, groupDrawMonths(rows, 4), 4, true);
    assert.ok(pages.length > 1);
    assert.deepEqual(Array.from(pages).flatMap(page => page.rows.map(row => row.draw)), rows);
    for (const page of pages) {
        assert.ok(page.height <= 7400);
        assert.equal(page.rows[0].y, 0);
        for (const [i, row] of page.rows.entries()) {
            assert.equal(row.size, 64);
            assert.equal(row.y, i * 72);
        }
        assert.equal(page.height, page.rows.at(-1).y + page.rows.at(-1).size);
    }
});

test('share header average uses average UP for UP pools and top-rarity average otherwise', () => {
    const { shareAverage } = vm.runInNewContext(source('shareHistory') + '\n({shareAverage})');
    const plain = value => JSON.parse(JSON.stringify(value));
    assert.deepEqual(plain(shareAverage({
        featured: { chance: .5 }, levels: [[5, '五星']], stats: { average: 62, averageFeatured: 91.5 }
    })), { label: '平均UP', value: 91.5 });
    assert.deepEqual(plain(shareAverage({
        levels: [[4, 'S']], stats: { average: 57.25, averageFeatured: 99 }
    })), { label: '平均S', value: 57.25 });
    assert.deepEqual(plain(shareAverage({
        silverDef: { hasUp: true }, levels: [[5, '五星']], stats: { average: 62, averageFeatured: 88 }
    })), { label: '平均UP', value: 88 });
    assert.deepEqual(plain(shareAverage({
        silverDef: { hasUp: false }, levels: [[5, '五星']], stats: { average: 62, averageFeatured: null }
    })), { label: '平均五星', value: 62 });
    assert.deepEqual(plain(shareAverage({
        levels: [[4, '四星']], stats: { average: 12.5, averageFeatured: null }
    })), { label: '平均四星', value: 12.5 });
});

test('game shortcut chooses the executable first and then falls back to process and title', () => {
    const match = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/js/tools/gameLinks.js'), 'utf8') + '\nanalysisTool');
    assert.equal(match({path:'"C:\\games\\STARrail.exe"',processName:'YuanShen.exe',name:'绝区零'}),'gachaStarRail');
    assert.equal(match({path:'C:/launcher.exe', processName:'ZenlessZoneZero.exe',name:'鸣潮'}),'gachaZzz');
    assert.equal(match({name:'鳴潮'}),'gachaWuwa');
    assert.equal(match({path:'/Games/SilverPalace.exe',name:'自定义'}),'gachaSilver');
    assert.equal(match({name:'原神'}),'gachaGenshin');
    assert.equal(match({path:'test-StarRail.exe'}),undefined);
});

test('first download verifies the archive, skips extras and later repairs only the changed weapon', async t => {
    const {createHash} = require('node:crypto');
    const hash = b => createHash('sha256').update(b).digest('hex');
    const dir = temp(t);
    const zip = new (require('jszip'))();
    const seed = require('../src/app/gameTools/catalog/zzz.json');
    const name = 'zzz-w_' + seed.weapons['深海访客'] + '-avatar.webp';
    const image = Buffer.from('RIFF0000WEBP');
    const entries = {};
    const { tasks } = await require('../src/app/gameTools/artPacks').plan(dir, 'zzz', seed);
    for (const { name: file } of tasks) {
        zip.file(file, image);
        entries[file] = [image.length, hash(image)];
    }
    zip.file('unexpected.txt','ignored');
    const bytes = await zip.generateAsync({type:'nodebuffer'});
    const pack = {tag:'art-1',entries,bytes:bytes.length,sha256:hash(bytes)};
    let archives = 0, singles = 0;
    const cache = createArtCache(dir, async (url, limit, tick) => {
        if (url.endsWith('.json')) return json({...seed, pack});
        if (url.endsWith('zzz.zip')) {
            archives++;
            tick(bytes.length);
            return bytes;
        }
        singles++;
        assert.match(url, /Weapon_/);
        return image;
    });
    const first = await cache.update('zzz');
    assert.equal(first.failed, 0);
    assert.equal(first.completed, Object.keys(entries).length);
    assert.equal(fs.existsSync(path.join(dir,'unexpected.txt')), false);
    assert.ok((await cache('zzz','深海访客','avatar')).endsWith(name));
    assert.equal((await cache.estimate('zzz')).count, 0);
    fs.writeFileSync(path.join(dir,'zzz',name),Buffer.from('RIFF9999WEBP'));
    assert.equal((await cache.estimate('zzz')).totalBytes, image.length);
    assert.equal((await cache.update('zzz')).total, 1);
    assert.deepEqual(fs.readFileSync(path.join(dir,'zzz',name)), image);
    assert.equal(archives, 1);
    assert.equal(singles, 1);
});

test('damaged release falls back to individual image hosts', async t => {
    const seed = require('../src/app/gameTools/catalog/zzz.json');
    let singles = 0;
    const cache = createArtCache(temp(t), async url => {
        if (url.endsWith('.json')) return json(seed);
        if (url.endsWith('.zip')) return Buffer.from('bad');
        singles++;
        return Buffer.from('RIFF0000WEBP');
    });
    const phases = [];
    const state = await cache.update('zzz', e => phases.push(e.phase));
    assert.ok(phases.includes('切换至原图源'));
    assert.equal(state.failed, 0);
    assert.equal(singles, state.total);
});

test('Chinese transfer labels are independent of the language of the selected pull', async t => {
    const {plan} = require('../src/app/gameTools/artPacks');
    const catalog = require('../src/app/gameTools/catalog/zzz.json');
    const id = 'w_' + catalog.weapons['純然たる犠牲'];
    const {tasks} = await plan(temp(t),'zzz',catalog);
    const batch = tasks.filter(item=>item.id===id);
    assert.equal(batch.length,1);
    assert.equal(batch[0].label,'牺牲洁纯');
    assert.ok(tasks.every(item=>!/[ぁ-ヿ]/.test(item.label)));
});

test('light cones have separate full-size banner art, with a local icon fallback', async t => {
    const tempPath = temp(t);
    const cache = createArtCache(tempPath,async url=>{
        if (url.endsWith('.json')) throw Error('offline');
        return Buffer.from('89504e470d0a1a0a','hex');
    });
    const banner = await cache('starRail','于夜色中','banner');
    assert.match(banner.url,/w_23001-portrait-v2.png$/);
    assert.deepEqual(banner.focus,[34,24,308]);
    assert.match(await cache('starRail','于夜色中','avatar'),/w_23001-avatar.png$/);
    const fallback = createArtCache(temp(t),async url=>{
        if (!url.includes('icon/light_cone/')) throw Error('unavailable');
        return Buffer.from('89504e470d0a1a0a','hex');
    });
    assert.match((await fallback('starRail','于夜色中','banner')).url,/w_23001-avatar.png$/);
});

test('Silver Palace motive banners use ArtworkPath separately from icons, including incremental upgrades', async t => {
    const dir = temp(t);
    const seed = require('../src/app/gameTools/catalog/silver.json');
    const id = 'w_12051001';
    const name = seed.labels[id];
    const { plan } = require('../src/app/gameTools/artPacks');
    const fresh = await plan(dir, 'silver', seed);
    const portraits = fresh.tasks.filter(item => item.kind === 'portrait' && item.id.startsWith('w_'));
    assert.equal(portraits.length, new Set(Object.values(seed.weapons)).size);
    assert.ok(portraits.every(item => item.hash && item.url.includes('/Character/Bg/T_Icon_CharacterWeapon_BG_')));
    assert.equal(imageURL('silver', 'w_../bad', 'portrait'), null);
    const icon = 'silver-w_12051001-avatar.webp';
    const bytes = Buffer.from('RIFF0000WEBP');
    const silverDir = path.join(dir, 'silver');
    fs.mkdirSync(silverDir, { recursive: true });
    fs.writeFileSync(path.join(silverDir, icon), bytes);
    const old = { ...seed, pack: null, focus: { [id]: [50, 54, 170] }, schema: 3, time: Date.now() };
    fs.writeFileSync(path.join(silverDir, 'silver.json'), json(old));
    const { tasks } = await plan(silverDir, 'silver', old);
    assert.deepEqual(tasks.filter(t => t.id === id).map(t => t.kind), ['portrait']);
    let now = Date.now();
    const urls = [];
    const cache = createArtCache(dir, async url => {
        urls.push(url);
        if (urls.length === 1) throw Error('offline');
        return bytes;
    }, () => now);
    const fallback = await cache('silver', name, 'banner');
    assert.equal(fallback.fallback, true);
    assert.deepEqual(fallback.focus, old.focus[id]);
    assert.equal(fallback.url, await cache('silver', name, 'avatar'));
    now += 31000;
    const banner = await cache('silver', name, 'banner');
    assert.match(banner.url, /silver-w_12051001-portrait-v3\.webp$/);
    assert.deepEqual(banner.focus, seed.focus.p_w_12051001);
    assert.equal(await cache('silver', name, 'portrait'), banner.url);
    assert.equal(urls.length, 2);
});

test('weapon banner focus overrides apply to icon-based weapon banners too', async t => {
    const dir = temp(t);
    const seed = require('../src/app/gameTools/catalog/genshin.json');
    const id = 'w_UI_EquipIcon_Bow_Amos';
    const focus = [48, 52, 165];
    fs.writeFileSync(path.join(dir, 'genshin.json'),
        json({ ...seed, schema: 3, time: Date.now(), focus: { [id]: focus } }));
    const cache = createArtCache(dir, async url => {
        if (url.endsWith('.json')) return json(seed);
        return Buffer.from('RIFF0000WEBP');
    });
    const banner = await cache('genshin', '阿莫斯之弓', 'banner');
    assert.match(banner.url, /genshin-w_UI_EquipIcon_Bow_Amos-avatar\.webp$/);
    assert.deepEqual(banner.focus, focus);
});

test('Bangboo names and item IDs share one cached avatar with a legacy ZZZ manifest', async t => {
    const dir = temp(t);
    const seed = require('../src/app/gameTools/catalog/zzz.json');
    const old = {...seed};
    delete old.bangboos;
    fs.writeFileSync(path.join(dir, 'zzz.json'), json({...old,schema:3,time:1}));
    const urls = [];
    const cache = createArtCache(dir, async url => {
        if (url.endsWith('.json')) return json(old);
        urls.push(url);
        return Buffer.from('RIFF____WEBP');
    });
    const avatar = await cache('zzz','梦游布','avatar');
    assert.ok(avatar.endsWith('zzz-b_49-avatar.webp'));
    assert.equal(await cache('zzz','Sleepwalkerboo','avatar'), avatar);
    assert.equal((await cache('zzz','54024','banner')).url, avatar);
    assert.equal(urls.length,1);
    assert.equal(urls[0], 'https://static.nanoka.cc/assets/zzz/BangbooGarageRole49.webp');
    assert.equal(imageURL('zzz','b_../../49','avatar'), null);
    assert.equal(imageURL('genshin','b_49','avatar')?.includes('BangbooGarageRole'), false);
    assert.equal((await cache('zzz','艾瑞儿','avatar')).endsWith('zzz-b_48-avatar.webp'),true);
    const {tasks} = await require('../src/app/gameTools/artPacks').plan(path.join(dir,'zzz'),'zzz',seed);
    assert.equal(tasks.filter(t=>t.id.startsWith('b_')).length,new Set(Object.values(seed.bangboos)).size - 2);
});

test('legacy flat artwork cache migrates into per-game folders without re-downloading', async t => {
    const dir = temp(t);
    const seed = require('../src/app/gameTools/catalog/zzz.json');
    const image = Buffer.from('RIFF0000WEBP');
    fs.writeFileSync(path.join(dir, 'zzz.json'), json({ ...seed, pack: null, schema: 3, time: Date.now() }));
    fs.writeFileSync(path.join(dir, 'zzz-13-avatar-crop.webp'), image);
    let requests = 0;
    const cache = createArtCache(dir, async () => { requests++; throw Error('offline'); });
    const avatar = await cache('zzz', '星见雅', 'avatar');
    assert.match(avatar, /[\\/]zzz[\\/]zzz-13-avatar-crop\.webp$/);
    assert.equal(requests, 0);
    assert.equal(fs.existsSync(path.join(dir, 'zzz.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'zzz-13-avatar-crop.webp')), false);
    assert.equal(fs.existsSync(path.join(dir, 'zzz', 'zzz.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'zzz', 'zzz-13-avatar-crop.webp')), true);
    assert.equal(cache.directory('zzz'), path.join(dir, 'zzz'));
});
