const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const fsSync = require('node:fs');
const vm = require('node:vm');
const {
    extractGachaUrls, findGameDirectory, findCacheDirectory, findGachaUrl, extractPlayerLogGachaUrl
} = require('../src/utils/analysisGacha/miHoMo/zzzCache');
const { selectZzzRequest } = require('../src/utils/analysisGacha/miHoMo/zzzRequests');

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

test('prefers the last game log link even when a stale cache link has the same timestamp', async () => {
    const page = 'https://webstatic.mihoyo.com/nap/event/e20230424gacha-v3/index.html'
        + new URL(v3.replace('sample%2Btoken%3D', 'fresh%2Btoken%3D')).search;
    const logUrl = extractPlayerLogGachaUrl([
        'web: 2 url: ' + page.replace('fresh%2Btoken%3D', 'earlier'),
        'web: 2 url: ' + page + '#/info,',
        'web: 2 url: ' + page.replace('webstatic.mihoyo.com', 'example.test')
    ].join('\n'));
    const selected = await selectZzzRequest(logUrl, [new URL(v3)], async url => {
        assert.equal(url.searchParams.get('authkey'), 'fresh+token=');
        assert.equal(url.searchParams.get('end_id'), '0');
        assert.equal(url.searchParams.get('size'), '5');
        return { list: [] };
    });
    assert.deepEqual(selected.firstPage, { list: [] });
});

test('serializes ZZZ requests, honors Retry-After and slows down when throttled', async () => {
    let now = 0;
    const starts = [];
    const destinations = [];
    const module = { exports: {} };
    const source = fsSync.readFileSync(path.join(__dirname, '../src/utils/analysisGacha/miHoMo/zzzRequests.js'), 'utf8');
    const dependencies = {
        'axios': { get: async href => {
            starts.push(now);
            destinations.push(href);
            now += 100;
            if (starts.length === 1) {
                throw Object.assign(new Error('too many requests'), {
                    response: { status: 429, headers: { 'retry-after': '3' } }
                });
            }
            if (starts.length === 2) return { data: { retcode: -110 } };
            return { data: { retcode: 0, data: { list: [] } } };
        } },
        'node:perf_hooks': { performance: { now: () => now } },
        'node:timers/promises': { setTimeout: async ms => { now += ms; } },
        './zzzPools': {}
    };
    vm.runInNewContext(source, { module, require: name => dependencies[name] });
    const { requestPage } = module.exports;
    const first = new URL(v3);
    const second = new URL(v3 + '&page=2');
    await Promise.all([requestPage(first), requestPage(second)]);
    assert.deepEqual(starts, [0, 3100, 7200, 8200]);
    assert.deepEqual(destinations, [first.href, first.href, first.href, second.href]);
});

test('retries a distinct credential after expiry but stops on a network error', async () => {
    const expired = Object.assign(new Error('expired'), { code: 'ZZZ_LINK_EXPIRED' });
    const old = new URL(v3);
    const duplicate = new URL(v3 + '&page=3');
    const fresh = new URL(v3.replace('sample%2Btoken%3D', 'fresh'));
    const attempts = [];
    const candidates = [old, duplicate, fresh];
    const selected = await selectZzzRequest(undefined, candidates, async url => {
        attempts.push(url.searchParams.get('authkey'));
        if (url.searchParams.get('authkey') !== 'fresh') throw expired;
        return { list: [] };
    });
    assert.deepEqual(attempts, ['sample+token=', 'fresh']);
    assert.equal(selected.url, fresh.href);

    const network = new Error('network down');
    let calls = 0;
    await assert.rejects(selectZzzRequest(undefined, candidates, async () => {
        calls++;
        throw network;
    }), network);
    assert.equal(calls, 1);
});

test('ZZZ speeds up gradually and counts time on the wire towards the interval', async () => {
    let now = 0, running = 0;
    const times = [];
    const module = { exports:{} };
    const deps = {
        axios:{get:async()=>{
            assert.equal(running++, 0);
            times.push(now);
            now += times.length === 30 ? 510 : 65;
            await Promise.resolve();
            running--;
            return {data:{retcode:0,data:{list:[]}}};
        }},
        'node:perf_hooks':{performance:{now:()=>now}},
        'node:timers/promises':{setTimeout:async ms=>{now+=ms;}},
        './zzzPools':{}
    };
    const source = fsSync.readFileSync(require.resolve('../src/utils/analysisGacha/miHoMo/zzzRequests'), 'utf8');
    vm.runInNewContext(source,{module,require:name=>deps[name]});
    await Promise.all(Array.from({length:45},()=>module.exports.requestPage(new URL(v3))));
    const gaps = times.slice(1).map((time,i)=>time-times[i]);
    assert.equal(gaps[0],320);
    assert.equal(gaps[12],300);
    assert.equal(gaps[24],280);
    assert.equal(gaps[29],510);
    assert.equal(Math.min(...gaps),280);
});
