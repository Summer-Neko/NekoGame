const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildActivity } = require('../src/app/pagesIpc/gameActivity');
const { getZzzPoolRequests, zzzChannelName } = require('../src/utils/analysisGacha/miHoMo/zzzPools');

test('game activity includes the selected date bounds and compares the preceding period', () => {
    const rows = [
        { start_time: '2026-12-08 11:00:00', duration: 3600 },
        { start_time: '2026-12-07 20:00:00', duration: 5400 },
        { start_time: '2026-12-07 09:00:00', duration: 60 },
        { start_time: '2026-12-02 15:00:00', duration: 600 },
        { start_time: '2026-12-01 19:00:00', duration: 1200 },
        { start_time: '2026-12-01 19:00:00', duration: 0 }
    ];
    const data = buildActivity(rows, '2026-12-08', 7);
    assert.equal(data.dates[0], '2026-12-02');
    assert.equal(data.dates.at(-1), '2026-12-08');
    assert.equal(data.sessions.length, 4);
    assert.equal(data.activeDays, 3);
    assert.equal(data.longestStreak, 2);
    assert.equal(data.longestSession, 5400);
    assert.equal(data.seconds, 9660);
    assert.equal(data.previousSeconds, 1200);
    assert.deepEqual(data.values, [600, 0, 0, 0, 0, 5460, 3600]);
});

test('cached signal search slots supplement the shared base channels without importing stale credentials', () => {
    const endpoint = 'https://public-operation-common.mihoyo.com/common/gacha_record/api/getGachaLogV3';
    const active = endpoint + '?game_biz=nap_cn&timestamp=200000&gacha_type=2001&real_gacha_type=2';
    const current = endpoint + '?game_biz=nap_cn&timestamp=200100&gacha_type=3012&real_gacha_type=3&gacha_id=sample&authkey=ignored';
    const stale = endpoint + '?game_biz=nap_cn&timestamp=100000&gacha_type=2012&real_gacha_type=2&gacha_id=stale';
    const foreign = endpoint + '?game_biz=nap_global&timestamp=200100&gacha_type=2055&real_gacha_type=2';
    const slot = active.replace('2001', '2003');
    const requests = getZzzPoolRequests(active, [current, current, stale, foreign, slot]);
    assert.equal(requests[0].type, '2001');
    assert.deepEqual(requests.slice(0,5).map(row => row.realType), ['2','2','2','3','3']);
    assert.equal(requests.find(row => row.type === '2003').name, '独家频段');
    assert.equal(zzzChannelName('2003'), '独家频段');
    assert.equal(requests.find(row => row.type === '3012').name, '音擎频段');
    assert.ok(requests.every(row => !/子频段|\d/.test(row.name)));
    assert.equal(requests.filter(row => row.type === '3012').length, 1);
    assert.deepEqual(requests.find(row => row.type === '3012').params, { gacha_id: 'sample' });
    assert.deepEqual(requests.find(row => row.type === '2012').params, {});
    assert(!requests.some(row => row.type === '2055'));
    assert.equal(zzzChannelName('2012'), zzzChannelName('2'));
    assert.equal(zzzChannelName('3012'), zzzChannelName('3'));
});
