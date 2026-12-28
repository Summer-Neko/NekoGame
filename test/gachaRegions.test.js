const test = require('node:test');
const assert = require('node:assert/strict');
const { extractWishUrl, matchesRegion } = require('../src/utils/analysisGacha/miHoMo/regions');
const { extractPlayerLogGachaUrl } = require('../src/utils/analysisGacha/miHoMo/zzzCache');

test('wish cache filters by client and world before using a link, even when region follows game_biz', () => {
    const asia = 'https://public-operation-hk4e-sg.hoyoverse.com/gacha_info/api/getGachaLog'
        + '?auth_appid=webview_gacha&authkey=test%2Bkey&game_biz=hk4e_global&region=os_asia';
    const eu = asia.replace('os_asia', 'os_euro');
    const cn = asia.replace('hoyoverse', 'mihoyo').replace('hk4e_global', 'hk4e_cn').replace('os_asia', 'cn_gf01');
    const cache = [asia, eu, cn].join('\0' + '1/0/');
    assert.equal(extractWishUrl(cache, 'hk4e', 'auto'), cn);
    assert.equal(extractWishUrl(cache, 'hk4e', 'asia'), asia);
    assert.equal(extractWishUrl(cache, 'hk4e', 'global'), eu);
    assert.equal(extractWishUrl(cache, 'hk4e', 'eu'), eu);
    assert.equal(extractWishUrl(cache, 'hk4e', 'na'), null);
    assert.equal(extractWishUrl(cache, 'hkrpg', 'cn'), null);
    assert.equal(extractWishUrl(asia.replace('hoyoverse', 'example'), 'hk4e', 'asia'), null);
    assert.equal(extractWishUrl(asia.replace('&region=os_asia', ''), 'hk4e', 'asia'), null);
    const rail = asia.replaceAll('hk4e', 'hkrpg').replace('os_asia', 'prod_official_cht');
    assert.equal(extractWishUrl(rail, 'hkrpg', 'hmt'), rail);
    assert.equal(extractWishUrl(rail, 'hkrpg', 'cn'), null);
});

test('ZZZ filters player log and fallback candidates before first-page requests', () => {
    const page = 'https://webstatic.hoyoverse.com/nap/event/e20230424gacha-v3/index.html'
        + '?game_biz=nap_global&auth_appid=webview_gacha&authkey=demo&region=prod_gf_us';
    const logs = 'web: 1 url: ' + page + '\nweb: 2 url: ' + page.replace('prod_gf_us', 'prod_gf_jp');
    const url = extractPlayerLogGachaUrl(logs, 'na');
    assert.equal(url.searchParams.get('region'), 'prod_gf_us');
    assert.equal(matchesRegion(url, 'nap', 'asia'), false);
    assert.equal(matchesRegion(url, 'nap', 'cn'), false);
    assert.equal(extractPlayerLogGachaUrl(logs, 'eu'), undefined);
});

test('CN and global ZZZ clients can coexist, with newest first in automatic mode', async t => {
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const { readPlayerLogGachaUrl } = require('../src/utils/analysisGacha/miHoMo/zzzCache');
    const root = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'neko-zzz-regions-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const cn = path.join(root, 'miHoYo', '绝区零', 'Player.log');
    const global = path.join(root, 'Cognosphere', 'Zenless Zone Zero', 'Player.log');
    const page = 'web: 1 url: https://webstatic.hoyoverse.com/nap/event/e20230424gacha-v3/index.html'
        + '?game_biz=nap_global&auth_appid=webview_gacha&authkey=demo&region=prod_gf_eu';
    for (const file of [cn, global]) await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(cn, page.replace('hoyoverse', 'mihoyo').replace('nap_global', 'nap_cn').replace('prod_gf_eu', 'prod_gf_cn'));
    await fs.writeFile(global, page);
    await fs.utimes(cn, 1000, 1000);
    const read = async selected => (await readPlayerLogGachaUrl(root, selected))?.searchParams.get('region');
    assert.equal(await read('auto'), 'prod_gf_eu');
    assert.equal(await read('cn'), 'prod_gf_cn');
    assert.equal(await read('eu'), 'prod_gf_eu');
    assert.equal(await read('na'), undefined);
});

test('Wuthering Waves sends every pool only to the selected service', async () => {
    const vm = require('node:vm');
    const fs = require('node:fs');
    const source = fs.readFileSync(require.resolve('../src/utils/analysisGacha/gachaUtils'), 'utf8');
    const hosts = new Set();
    const dependencies = {
        axios: { post: async url => {
            hosts.add(new URL(url).hostname);
            return { data: { code: 0, data: [] } };
        } },
        '../../app/database': {},
        './wuwaStore': { saveWuwaPool: () => 0 }
    };
    const { fetchAllGachaLogs } = vm.runInNewContext(source + ';module.exports', {
        module: {}, require: id => dependencies[id]
    });
    for (const [selected, suffix] of [['global', 'net'], ['cn', 'com']]) {
        hosts.clear();
        await fetchAllGachaLogs({ playerId: '123' }, () => {}, selected);
        assert.deepEqual([...hosts], ['gmserver-api.aki-game2.' + suffix]);
    }
});
