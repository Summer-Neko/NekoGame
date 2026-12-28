const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../src/app/sql');
const {
    normalizeTimestamp, normalizeOfficialRows, parseSilverImport, buildExportPayload, POOL_DEFS
} = require('../src/utils/analysisGacha/silverRecords');
const { parseHeKv } = require('../src/utils/analysisGacha/silverHeSdk');
const { SILVER_SCHEMA_SQL, saveRecords, loadRecords, getUids } = require('../src/utils/analysisGacha/silverStore');
const SilverStats = require('../src/js/gameTools/silverStats');

function varint(value) {
    const bytes = [];
    let remaining = value;
    do {
        let byte = remaining % 128;
        remaining = Math.floor(remaining / 128);
        if (remaining) byte |= 0x80;
        bytes.push(byte);
    } while (remaining);
    return Buffer.from(bytes);
}

test('reads HeSDK key-value records using the crc v4 size table', () => {
    const entries = [
        ['HeSDKAccount.HeSDKUserInfo_onekey', Buffer.from('value-one')],
        ['HeSDKUserInfo.HeSDKGameRoleId', Buffer.concat([varint(6), Buffer.from('123456')])]
    ];
    let body = Buffer.from([0]);
    for (const [key, value] of entries) {
        const keyBytes = Buffer.from(key);
        body = Buffer.concat([body, varint(keyBytes.length), keyBytes, varint(value.length), value]);
    }
    const kv = Buffer.concat([Buffer.alloc(4), body]);
    const crc = Buffer.alloc(64);
    crc.writeUInt32LE(4, 4);
    crc.writeUInt32LE(kv.length - 4, 28);
    crc.writeUInt32LE(0, 32);
    const items = parseHeKv(kv, crc);
    assert.deepEqual(Object.keys(items).sort(), entries.map(([key]) => key).sort());
    assert.deepEqual(Buffer.from(items[entries[0][0]]), entries[0][1]);
    assert.equal(items[entries[1][0]].length, 7);
    assert.deepEqual(parseHeKv(Buffer.alloc(4), Buffer.alloc(4)), {});
});

function officialTen() {
    return [['x', 0], ['y', 0], ['x', 0], ['up', 4], ['x', 0], ['x', 0], ['z', 0], ['y', 0], ['off', 3], ['x', 0]]
        .map(([name, level]) => ({
            pool_type_name: '限时剧目', item_name: name, item_type_name: level ? '角色' : '动机',
            date: '2026-12-01 08:00:00', level: String(level)
        }));
}

test('normalizes API rows newest-first and keeps same-second occurrences distinct and stable', () => {
    const rules = normalizeOfficialRows('2001', officialTen());
    assert.equal(rules.length, 10);
    assert.deepEqual(rules.map(item => item.position), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(rules.map(item => item.seen_order), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(new Set(rules.map(item => item.id)).size, 10);
    assert.equal(rules[3].quality_level, 5);
    assert.equal(rules[3].is_up, true);
    assert.equal(rules[8].is_up, false);
    assert.equal(rules[0].card_pool_type, '限时剧目');
    assert.equal(rules[0].item_type, '动机');
    // 重复整理同一快照必须得到相同的稳定 id。
    assert.deepEqual(normalizeOfficialRows('2001', officialTen()).map(item => item.id), rules.map(item => item.id));
    assert.throws(() => normalizeOfficialRows('2001', [
        { ...officialTen()[0], date: '2026-12-01 08:00:00' },
        { ...officialTen()[1], date: '2026-12-01 08:00:01' }
    ]), /时间顺序/);
    assert.throws(() => normalizeOfficialRows('2001', [{ ...officialTen()[0], level: 9 }]), /星级/);
    assert.throws(() => normalizeOfficialRows('1001', officialTen()), /UP/);
    assert.throws(() => normalizeOfficialRows('9999', officialTen()), /未知卡池/);
});

test('normalizes timestamps to Beijing time and rejects impossible dates', () => {
    assert.equal(normalizeTimestamp('2026/12/1 8:05'), '2026-12-01 08:05:00');
    assert.equal(normalizeTimestamp('2026-12-01T00:00:00Z'), '2026-12-01 08:00:00');
    assert.equal(normalizeTimestamp('2026-12-01T10:00:00+08:00'), '2026-12-01 10:00:00');
    assert.throws(() => normalizeTimestamp('2026-02-30 12:00:00'), /日期/);
    assert.throws(() => normalizeTimestamp('not a date'), /日期/);
});

test('imports old log_data, v2 backups and UIGF envelopes, and exports a UIGF v4 payload', () => {
    const rules = normalizeOfficialRows('2001', officialTen());
    const old = {
        role_id: '123456789', log_data: officialTen().map((row, index) => ({
            item_name: row.item_name, item_type_name: row.item_type_name, pool_type_name: row.pool_type_name,
            level: rules[index].level, date: row.date
        }))
    };
    const fromOld = parseSilverImport(old);
    assert.equal(fromOld.uid, '123456789');
    assert.deepEqual(fromOld.records.map(item => item.id), rules.map(item => item.id));
    assert.deepEqual(fromOld.records.map(item => item.name), rules.map(item => item.name));

    const payload = buildExportPayload('123456789', rules);
    assert.equal(payload.info.export_app, 'NekoGame');
    assert.equal(payload.info.export_app_version, require('../package.json').version);
    assert.equal(payload.info.version, 'v4.0');
    assert.ok(Number.isInteger(payload.info.export_timestamp));
    assert.equal(payload.silverpalace.length, 1);
    const account = payload.silverpalace[0];
    assert.equal(account.uid, '123456789');
    assert.equal(account.timezone, 8);
    assert.equal(account.lang, 'zh-cn');
    assert.equal(account.list.length, 10);
    assert.deepEqual(account.list.map(item => item.name), rules.map(item => item.name).reverse());
    for (const item of account.list) {
        for (const field of ['uigf_gacha_type', 'gacha_type', 'gacha_id', 'item_id', 'count', 'time', 'name', 'item_type', 'rank_type', 'id', 'level', 'seen_order']) {
            assert.equal(typeof item[field], 'string', field);
        }
        assert.equal(typeof item.is_up, 'boolean');
        assert.match(item.id, /^\d{1,19}$/);
        assert.match(item.time, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
        assert.equal(item.count, '1');
        assert.ok(POOL_DEFS[item.gacha_type]);
    }
    const roundTrip = parseSilverImport(payload);
    assert.equal(roundTrip.uid, '123456789');
    assert.deepEqual(roundTrip.records.map(item => item.name), rules.map(item => item.name));
    assert.deepEqual(roundTrip.records.map(item => item.id), rules.map(item => item.id));
    assert.deepEqual(roundTrip.records.map(item => [item.quality_level, item.is_up, item.level]),
        rules.map(item => [item.quality_level, item.is_up, item.level]));

    // SilverPalaceGachaStats v2 备份仍可导入。
    const legacyV2 = {
        records: rules.map(record => ({
            pool_id: record.pool_id, item_name: record.name, item_type: record.item_type,
            rarity: record.quality_level, is_up: record.is_up, level: record.level,
            pulled_at: record.timestamp, seen_order: record.seen_order
        }))
    };
    assert.deepEqual(parseSilverImport(legacyV2, '123456789').records.map(item => item.id), rules.map(item => item.id));

    const plain = parseSilverImport({
        records: [
            { pool_id: '3001', item_name: 'a', item_type: '动机', rarity: 5, is_up: true, pulled_at: '2026-12-01T00:00:00Z' },
            { pool_id: '3001', item_name: 'b', item_type: '动机', level: 1, pulled_at: '2026-12-01 09:00:00' }
        ]
    }, '42');
    assert.equal(plain.uid, '42');
    assert.equal(plain.records[0].name, 'b');
    assert.equal(plain.records[0].quality_level, 4);
    assert.equal(plain.records[1].name, 'a');
    assert.equal(plain.records[1].timestamp, '2026-12-01 08:00:00');
    assert.throws(() => parseSilverImport([{ pool_id: '9999', item_name: 'x', rarity: 5 }], '42'), /卡池未知/);
    assert.throws(() => parseSilverImport([{ pool_id: '2001', item_name: 'x', level: 4, rarity: 4 }], '42'), /冲突/);
    assert.throws(() => parseSilverImport({ role_id: '', log_data: [] }, undefined), /UID/);
});

test('imports the raw official snapshot format from SilverPalaceGachaStats', () => {
    const raw = { role_id: '7', pools: { '2001': { rows: officialTen() } } };
    const parsed = parseSilverImport(raw);
    assert.equal(parsed.records.length, 10);
    assert.equal(parsed.records[0].name, 'x');
    assert.equal(parsed.records[3].is_up, true);
});

test('recognizes simplified and traditional Chinese pool names', () => {
    const traditional = {
        role_id: '123456789',
        log_data: [{
            item_name: '灰姑娘', item_type_name: '角色', pool_type_name: '限時劇目',
            level: 4, date: '2026-12-18 10:00:00'
        }]
    };
    const parsed = parseSilverImport(traditional);
    assert.equal(parsed.records.length, 1);
    assert.equal(parsed.records[0].pool_id, '2001');
    assert.equal(parsed.records[0].card_pool_type, '限时剧目');
    assert.equal(parsed.records[0].is_up, true);
    assert.equal(SilverStats.resolvePoolId('限時劇目'), '2001');
    assert.equal(SilverStats.resolvePoolId('固定劇目'), '1001');
    assert.equal(SilverStats.recordPoolId({ card_pool_type: '限時獨白' }), '3001');
    assert.equal(SilverStats.recordPoolId({ card_pool_type: '固定獨白' }), '1002');
    assert.equal(SilverStats.recordPoolId({ card_pool_type: '首演劇目' }), '4001');
});

function pull(rarity, up = false, name = 'x', date = '2026-12-15 10:00:00', pid = '2001', index = 0) {
    return {
        id: index, pool_id: pid, pool_name: POOL_DEFS[pid]?.name || pid,
        card_pool_type: POOL_DEFS[pid]?.name || pid, item_type: rarity === 5 ? '角色' : '动机',
        name, quality_level: rarity, is_up: up, timestamp: date
    };
}

test('silver stats follow limited-character UP pity rules', () => {
    const rows = Array.from({ length: 11 }, () => pull(3))
        .concat([pull(5, false, '库拉蒂')])
        .concat(Array.from({ length: 4 }, () => pull(3)))
        .concat([pull(5, true, '灰姑娘')])
        .concat(Array.from({ length: 3 }, () => pull(3)));
    const st = SilverStats.computePool('2001', rows);
    assert.equal(st.total, 20);
    assert.equal(st.counts[5], 2);
    assert.equal(st.fiveStars[0].pity, 12);
    assert.equal(st.fiveStars[0].pullNo, 12);
    assert.equal(st.fiveStars[0].isUp, false);
    assert.equal(st.fiveStars[1].pity, 5);
    assert.equal(st.fiveStars[1].pullNo, 17);
    assert.equal(st.fiveStars[1].upPity, 17);
    assert.equal(st.fiveStars[1].isUp, true);
    assert.equal(st.currentPity, 3);
    assert.equal(st.remaining, 97);
    assert.equal(st.upCount, 1);
    assert.equal(st.offCount, 1);
    assert.equal(st.upRate, 50);
    assert.equal(st.avg5, 8.5);
    assert.equal(st.expectedAvg, 71.4);
    assert.equal(st.hasUp, true);
    assert.equal(st.spentCrystals, 20 * 160);
    assert.equal(st.pityStatus, 'known');
});

test('off-banner golds do not reset limited UP pity; fixed pools reset on any gold', () => {
    const rows = [pull(5, false), pull(5, false), pull(5, false)].concat(Array.from({ length: 7 }, () => pull(3)));
    const limited = SilverStats.computePool('2001', rows);
    assert.equal(limited.currentPity, 10);
    assert.equal(limited.remaining, 90);
    assert.equal(limited.sinceAny, 7);

    const fixedRows = Array.from({ length: 79 }, () => pull(3, false, 'x', '2026-12-15 10:00:00', '1001'))
        .concat([pull(5, false, '某常驻', '2026-12-15 10:00:00', '1001')])
        .concat([pull(3, false, 'x', '2026-12-15 10:00:00', '1001')]);
    const fixed = SilverStats.computePool('1001', fixedRows);
    assert.equal(fixed.currentPity, 1);
    assert.equal(fixed.remaining, 79);
    assert.equal(fixed.hardPity, 80);
    assert.equal(fixed.expectedAvg, null);
    assert.equal(fixed.hasUp, false);
});

test('debut and overall statistics match the reference calculations', () => {
    const debutRows = Array.from({ length: 49 }, () => pull(3, false, 'x', '2026-12-15 10:00:00', '4001'))
        .concat([pull(5, false, '库拉蒂', '2026-12-15 10:00:00', '4001')]);
    const debut = SilverStats.computePool('4001', debutRows);
    assert.equal(debut.total, 50);
    assert.equal(debut.currentPity, 0);
    assert.equal(debut.fiveStars[0].pity, 50);
    assert.equal(debut.hardPity, 50);
    assert.equal(debut.pityStatus, 'debut_limit');
    assert.equal(debut.remaining, null);

    const rows = Array.from({ length: 10 }, (_, i) => pull(3, false, 'x', '2026-12-15 10:00:00', '2001', i))
        .concat([pull(5, true, '灰姑娘', '2026-12-15 10:00:00', '2001', 10)])
        .concat([pull(3, false, 'x', '2026-12-15 10:00:00', '1001', 11)]);
    const summary = SilverStats.computeAll(rows);
    assert.equal(summary.overall.total, 12);
    assert.equal(summary.overall.counts[5], 1);
    assert.equal(summary.overall.avg5, 11);
    assert.equal(summary.pools.length, 5);
    assert.equal(summary.fiveStars.length, 1);
    assert.equal(summary.fiveStars[0].poolId, '2001');
});

test('silver stats flag over-limit histories', () => {
    for (const n of [99, 100]) {
        const st = SilverStats.computePool('2001', Array.from({ length: n }, () => ({})).concat([{ rarity: 5, is_up: true }]));
        assert.equal(st.currentPity, 0);
        assert.equal(st.historyError, n === 100);
        assert.equal(st.fiveStars[0].overLimit, n === 100);
    }
    for (const [n, status, remaining] of [[0, 'empty', null], [99, 'lower_bound', 1], [100, 'invalid', null], [101, 'invalid', null]]) {
        const st = SilverStats.computePool('2001', Array.from({ length: n }, () => ({})));
        assert.equal(st.pityStatus, status);
        assert.equal(st.remaining, remaining);
        assert.equal(st.avg5, null);
        assert.equal(st.upRate, null);
    }
});

test('silver UP resets to zero even at hard pity', () => {
    for (const [pid, hard] of [['2001', 100], ['3001', 80]]) {
        const rows = Array.from({ length: hard - 1 }, () => pull(3, false, 'x', '2026-12-15 10:00:00', pid))
            .concat([pull(5, true, 'up', '2026-12-15 10:00:00', pid)])
            .concat(Array.from({ length: 5 }, () => pull(3, false, 'x', '2026-12-15 10:00:00', pid)));
        const st = SilverStats.computePool(pid, rows);
        assert.equal(st.fiveStars[0].upPity, hard);
        assert.equal(st.currentPity, 5);
        assert.equal(st.remaining, hard - 5);
        assert.equal(st.historyError, false);
    }
    // 提前出 UP 正常归零，不继承这 10 抽。
    const early = Array.from({ length: 20 }, () => pull(3)).concat([pull(5, true, 'up')]);
    assert.equal(SilverStats.computePool('2001', early).currentPity, 0);
    // 固定池不适用 UP 继承规则。
    const fixed = Array.from({ length: 79 }, () => pull(3, false, 'x', '2026-12-15 10:00:00', '1001'))
        .concat([pull(5, false, 'gold', '2026-12-15 10:00:00', '1001')]);
    assert.equal(SilverStats.computePool('1001', fixed).currentPity, 0);
});

test('silver record store is idempotent, never deletes old rows and keeps positions', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-silver-'));
    const db = new Database(path.join(root, 'gacha.db'));
    t.after(() => db.close());
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await new Promise((resolve, reject) => db.run(SILVER_SCHEMA_SQL, error => error ? reject(error) : resolve()));
    const rows = normalizeOfficialRows('2001', officialTen());
    const first = await saveRecords(db, '123456789', rows);
    assert.deepEqual(first, { inserted: 10, total: 10, read: 10 });
    const second = await saveRecords(db, '123456789', rows);
    assert.deepEqual(second, { inserted: 0, total: 10, read: 10 });
    const loaded = await loadRecords(db, '123456789');
    assert.deepEqual(loaded.map(item => item.name), rows.map(item => item.name));
    assert.deepEqual(loaded.map(item => item.position), rows.map(item => item.position));
    assert.deepEqual(await getUids(db), ['123456789']);
    // 只导入一部分不会删除其余历史。
    const partial = await saveRecords(db, '123456789', rows.slice(0, 2));
    assert.deepEqual(partial, { inserted: 0, total: 10, read: 2 });
    assert.equal((await loadRecords(db, '123456789')).length, 10);
});

test('Silver Palace preserves server local times and timezone metadata across JSON round trips', () => {
    for (const [zone, local] of [[1, '2026-12-01 01:00:00'], [-5, '2026-11-30 19:00:00']]) {
        const row = { ...officialTen()[0], date: '2026-12-01T00:00:00Z' };
        const records = normalizeOfficialRows('2001', [row], zone);
        assert.equal(records[0].timestamp, local);
        const payload = buildExportPayload('123', records);
        assert.equal(payload.silverpalace[0].timezone, zone);
        const imported = parseSilverImport(payload);
        assert.equal(imported.records[0].timestamp, local);
        assert.equal(imported.records[0].timezone, zone);
        assert.equal(imported.records[0].id, records[0].id);
    }
});

test('nested official log_data needs a role and imports without a link or login session', () => {
    const response = { code: 0, data: { log_data: officialTen() } };
    assert.throws(() => parseSilverImport(response), /UID/);
    const imported = parseSilverImport(response, '42');
    assert.equal(imported.uid, '42');
    assert.deepEqual(imported.records.map(row => row.id), normalizeOfficialRows('2001', officialTen()).map(row => row.id));
});
