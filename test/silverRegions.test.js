const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
    SILVER_REGIONS, GACHA_SECRET, GACHA_HOST, GACHA_HOST_GLOBAL,
    buildRedirectUrl, buildAuthorizeRequest, fetchPage
} = require('../src/utils/analysisGacha/silverHeSdk');

const baseSession = {
    roleId: '3601367788',
    userId: '5EW1R34TSJ83GKS8EBW06H2001',
    serverId: '976',
    udid: '25f3df648ff61ca69520dc5be6b63aa81719',
    channelName: 'email',
    channelToken: Buffer.from('channel-token'),
    heiToken: Buffer.from('hei-token'),
    gameVersion: '1.0.1.0'
};

function signOf(url) {
    const query = url.split('?')[1];
    const parts = query.split('&');
    const sign = parts.pop().slice('sign='.length);
    return { formatted: parts.join('&'), sign };
}

test('global and CN region profiles use the matching HeSDK and gacha services', () => {
    assert.equal(SILVER_REGIONS.cn.sdkBaseUrl, 'https://loginapi.leyuansu.com/v3/');
    assert.equal(SILVER_REGIONS.cn.dcAppId, 'silver_pccn_prod');
    assert.equal(SILVER_REGIONS.cn.gachaHost, GACHA_HOST);
    assert.equal(SILVER_REGIONS.cn.region, 'cn');

    assert.equal(SILVER_REGIONS.global.sdkBaseUrl, 'https://login.elementagames.com/v3/');
    assert.equal(SILVER_REGIONS.global.dcAppId, 'silver_pcen_prod');
    assert.equal(SILVER_REGIONS.global.gachaHost, GACHA_HOST_GLOBAL);
    assert.equal(SILVER_REGIONS.global.region, 'asia');
    assert.equal(SILVER_REGIONS.global.launcherName, 'SilverPalaceLauncherGlobal');
});

test('builds signed redirect URLs for both regions', () => {
    const ticket = Buffer.from('ticket-abc');
    const globalUrl = buildRedirectUrl({ ...baseSession, region: 'global' }, ticket, '2001', 1798118834);
    const parsed = new URL(globalUrl);
    assert.equal(parsed.origin, 'https://pd-release-asia-gacha.silverpalacegame.com');
    assert.equal(parsed.pathname, '/gacha/redirect');
    assert.equal(parsed.searchParams.get('region'), 'asia');
    assert.equal(parsed.searchParams.get('lang'), 'c_zh');
    assert.equal(parsed.searchParams.get('packtype'), 'release');
    assert.equal(parsed.searchParams.get('pool_id'), '2001');
    assert.equal(parsed.searchParams.get('timeoffset'), '28800');
    assert.equal(parsed.searchParams.get('timestamp'), '1798118834');
    assert.equal(parsed.searchParams.get('role_id'), baseSession.roleId);
    assert.equal(parsed.searchParams.get('user_id'), baseSession.userId);
    assert.equal(parsed.searchParams.get('world_id'), baseSession.serverId);
    assert.equal(parsed.searchParams.get('udid'), baseSession.udid);
    const { formatted, sign } = signOf(globalUrl);
    assert.equal(sign, crypto.createHash('md5').update(formatted + GACHA_SECRET).digest('hex'));

    const cnUrl = buildRedirectUrl({ ...baseSession, region: 'cn' }, ticket, '2001', 1798118834);
    assert.equal(new URL(cnUrl).origin, 'https://' + GACHA_HOST);
    assert.equal(new URL(cnUrl).searchParams.get('region'), 'cn');
});

test('buildAuthorizeRequest selects region DC appid and encrypts session tokens', () => {
    for (const [region, appId] of [['cn', 'silver_pccn_prod'], ['global', 'silver_pcen_prod']]) {
        const { payload, headers, key } = buildAuthorizeRequest({ ...baseSession, region });
        try {
            assert.equal(headers['Lys-DcAppId'], appId);
            assert.equal(headers['sdk-appid'], 'silver');
            assert.equal(headers['sdk-udid'], baseSession.udid);
            const raw = Buffer.from(payload, 'base64');
            const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
            decipher.setAuthTag(raw.subarray(-16));
            const body = JSON.parse(Buffer.concat([decipher.update(raw.subarray(12, -16)), decipher.final()]).toString('utf8'));
            assert.deepEqual(body, {
                channelToken: 'channel-token',
                heiToken: 'hei-token',
                udid: baseSession.udid,
                channelName: 'email'
            });
        } finally {
            key.fill(0);
        }
    }
});

test('fetchPage sends list requests to the selected gacha host', async () => {
    const seen = [];
    const fetchImpl = async url => {
        seen.push(new URL(url));
        return {
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            text: async () => JSON.stringify({ code: 0, data: { log_data: [], next_cursor: null } })
        };
    };
    await fetchPage('test-token', 1, '', { fetchImpl, gachaHost: GACHA_HOST_GLOBAL });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].origin, 'https://' + GACHA_HOST_GLOBAL);
    assert.equal(seen[0].pathname, '/server/index.php/gacha/get_list');
});
