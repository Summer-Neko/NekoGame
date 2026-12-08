const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
    extractGachaUrls, findGameDirectory, findCacheDirectory, findGachaUrl
} = require('../src/utils/analysisGacha/miHoMo/zzzCache');

const v3 = 'https://public-operation-common.mihoyo.com/common/gacha_record/api/getGachaLogV3'
    + '?game_biz=nap_cn&authkey=sample%2Btoken%3D&auth_appid=webview_gacha&timestamp=200&gacha_type=2001';
const legacy = 'https://public-operation-nap.hoyoverse.com/common/gacha_record/api/getGachaLog'
    + '?timestamp=100&auth_appid=webview_gacha&authkey=demo&game_biz=nap_global';

test('reads both API generations, preserves the encoded key and rejects unrelated hosts', () => {
    const unrelated = v3.replace('public-operation-common.mihoyo.com', 'example.test');
    const invalid = v3.replace('game_biz=nap_cn', 'game_biz=hk4e_cn');
    const [first, second, ...rest] = extractGachaUrls([v3, legacy, unrelated, invalid].join('\0\x16'));
    assert.equal(first.href, v3);
    assert.equal(first.searchParams.get('authkey'), 'sample+token=');
    assert.equal(second.href, legacy);
    assert.equal(rest.length, 0);
});

test('recovers a relocated game and reads the newest request from the active cache', async t => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-zzz-test-'));
    t.after(() => fs.rm(temp, { recursive: true, force: true }));
    const game = path.join(temp, 'games', 'ZenlessZoneZero Game');
    const localLow = path.join(temp, 'LocalLow');
    const logs = path.join(localLow, 'miHoYo', '绝区零');
    const caches = path.join(game, 'ZenlessZoneZero_Data', 'webCaches');
    const older = path.join(caches, '2.44.0.0', 'Cache', 'Cache_Data');
    const current = path.join(caches, '2.56.0.0', 'Cache', 'Cache_Data');
    await Promise.all([fs.mkdir(older, { recursive: true }), fs.mkdir(current, { recursive: true }), fs.mkdir(logs, { recursive: true })]);
    await fs.writeFile(path.join(game, 'ZenlessZoneZero.exe'), '');
    await fs.writeFile(path.join(logs, 'Player.log'),
        `Direct3D 12\n[Subsystems] Discovering subsystems at path ${game.replace(/\\/g, '/')}/ZenlessZoneZero_Data/UnitySubsystems\n`);
    for (const [directory, days] of [[older, 3], [current, 1]]) {
        const time = new Date(Date.now() - days * 86400000);
        await fs.utimes(path.dirname(directory), time, time);
    }
    await fs.writeFile(path.join(current, 'data_1'), '\0' + legacy + '\0');
    await fs.writeFile(path.join(current, 'f_000023'), '\x03' + v3 + '\x02');
    await fs.writeFile(path.join(older, 'data_2'), v3.replace('timestamp=200', 'timestamp=999'));

    const found = await findGameDirectory([path.join(temp, 'missing', 'ZenlessZoneZero.exe')], localLow);
    assert.equal(found, game);
    assert.equal(await findCacheDirectory(found), current);
    assert.equal((await findGachaUrl(current)).href, v3);
});

test('provides a readable error when the active cache has no gacha link', async t => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-zzz-test-'));
    t.after(() => fs.rm(temp, { recursive: true, force: true }));
    await fs.writeFile(path.join(temp, 'data_2'), 'no matching request');
    await assert.rejects(findGachaUrl(temp), /没有调频记录链接/);
});
