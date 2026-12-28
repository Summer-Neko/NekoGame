const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
    SILVER_REGIONS, GACHA_SECRET, GACHA_HOST, resolveGachaProfile, sessionCandidates,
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
    assert.equal(SILVER_REGIONS.global.gachaHost, undefined);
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

for (const [serverId, region, offset] of [
    ['976', 'asia', '28800'], ['977', 'hmt', '28800'], ['978', 'eu', '3600'], ['979', 'na', '-18000']
]) {
    test('redirect and list use the logged-in world ' + region, async () => {
        const session = { ...baseSession, region: 'global', serverId };
        const profile = resolveGachaProfile(session, region);
        const origin = 'https://pd-release-' + region + '-gacha.silverpalacegame.com';
        assert.deepEqual(resolveGachaProfile({ region: 'global', world_id: Number(serverId) }), profile);
        const redirect = buildRedirectUrl(session, 'ticket', '2001', 1700000000);
        const parsed = new URL(redirect);
        assert.equal(parsed.origin, origin);
        assert.equal(parsed.searchParams.get('world_id'), serverId);
        assert.equal(parsed.searchParams.get('region'), region);
        assert.equal(parsed.searchParams.get('timeoffset'), offset);
        const { formatted, sign } = signOf(redirect);
        assert.equal(sign, crypto.createHash('md5').update(formatted + GACHA_SECRET).digest('hex'));
        const seen = [];
        await fetchPage('test-token', 2, 'cursor', {
            gachaHost: profile.gachaHost,
            fetchImpl: async url => {
                seen.push(new URL(url));
                return { status: 200, text: async () => JSON.stringify({ code: 0 }) };
            }
        });
        assert.equal(seen[0].origin, origin);
        assert.equal(seen[0].pathname, '/server/index.php/gacha/get_list');
        assert.equal(seen[0].searchParams.get('cursor'), 'cursor');
    });
}

test('unknown and mismatched worlds fail without defaulting to Asia or overwriting role identity', () => {
    const session = { region: 'global', serverId: '979' };
    assert.throws(() => resolveGachaProfile(session, 'eu'), /切换/);
    assert.equal(session.serverId, '979');
    assert.throws(() => resolveGachaProfile({ region: 'cn', serverId: '123' }, 'na'), /切换/);
    for (const serverId of [undefined, '', '980', '__proto__']) {
        assert.throws(() => buildRedirectUrl({ region: 'global', serverId }, 'ticket', '2001'), /无法识别/);
    }
});

test('auto prioritizes the most recently updated client, manual selects only matching installations', async t => {
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const root = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'neko-servers-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    for (const folder of ['HeSDK', 'HeSDKGlobal']) {
        const dir = path.join(root, 'Saved', folder, 'Data');
        await fs.mkdir(dir, { recursive: true });
        for (const file of ['HeSDK', 'HeSDK.crc']) {
            const target = path.join(dir, file);
            await fs.writeFile(target, '');
            if (folder === 'HeSDK') await fs.utimes(target, 1000, 1000);
        }
    }
    const regions = async mode => (await sessionCandidates([root], mode)).map(item => item.region);
    assert.deepEqual(await regions('auto'), ['global', 'cn']);
    assert.deepEqual(await regions('eu'), ['global']);
    assert.deepEqual(await regions('cn'), ['cn']);
});
