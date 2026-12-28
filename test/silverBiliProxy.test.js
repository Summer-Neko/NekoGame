const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
    parseCapturedRedirect, parseCapturedAccessToken, fetchPoolRowsWithToken, makeCertificatePair
} = require('../src/utils/analysisGacha/silverBiliProxy');
const { displayUid, storedUidFor } = require('../src/utils/analysisGacha/silverIdentity');

test('parses the Bilibili game redirect and its captured access token', () => {
    const redirect = 'https://pd-release-cn-gacha.happyelement.com.cn/gacha/redirect?inapp=1&pool_id=2001'
        + '&region=cn&role_id=1005870630&ticket=secret&sign=deadbeef';
    assert.deepEqual(parseCapturedRedirect(redirect), { poolId: '2001', roleId: '1005870630' });
    assert.equal(parseCapturedRedirect('/c_zh/gacha'), null);
    assert.equal(parseCapturedRedirect('/gacha/redirect?pool_id=9999&role_id=1005870630'), null);
    assert.equal(parseCapturedAccessToken('<script>GACHA_ACCESS_TOKEN = "abc123";</script>'), 'abc123');
    assert.equal(parseCapturedAccessToken('GACHA_ACCESS_TOKEN = ""'), '');
    assert.equal(parseCapturedAccessToken('no token here'), null);
});

test('captured Bilibili token follows the same cursor pagination as official records', async () => {
    const seen = [];
    const fetchImpl = async url => {
        const page = new URL(url).searchParams.get('page');
        seen.push(page);
        const data = page === '1'
            ? { total_page: 2, next_cursor: 'next-page', log_data: [
                { item_name: '甲', item_type_name: '角色', date: '2026-12-25 20:12:35', level: 3 }
            ] }
            : { total_page: 2, next_cursor: null, log_data: [
                { item_name: '乙', item_type_name: '角色', date: '2026-12-24 20:12:35', level: 4 }
            ] };
        return { status: 200, headers: new Headers(), text: async () => JSON.stringify({ code: 0, data }) };
    };
    const rows = await fetchPoolRowsWithToken(Buffer.from('test-token'), '2001', { fetchImpl });
    assert.deepEqual(seen, ['1', '2']);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].pool_id, '2001');
    assert.equal(rows[0].seen_order, 0);
    assert.equal(rows[1].seen_order, 1);
});

test('international UID labels hide the storage namespace without hiding the region', () => {
    const asia = storedUidFor({ id:'global', region:'asia' }, '3601367788');
    assert.equal(asia, 'asia 3601367788');
    assert.equal(displayUid(asia), '亚洲服 · 3601367788');
    assert.equal(displayUid('3601367788'), '3601367788');
});

test('temporary capture certificate is a constrained CA and a matching host leaf', () => {
    const certificate = makeCertificatePair();
    const ca = new crypto.X509Certificate(certificate.caCertPem);
    const leaf = new crypto.X509Certificate(certificate.leafCertPem);
    assert.equal(ca.ca, true);
    assert.equal(leaf.ca, false);
    assert.equal(leaf.checkIssued(ca), true);
    assert.equal(leaf.verify(ca.publicKey), true);
    assert.match(leaf.subjectAltName, /pd-release-cn-gacha\.happyelement\.com\.cn/);
    assert.equal(certificate.thumbprint.length, 40);
});
