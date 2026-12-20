const basePools = [
    ['2001', '2', '独家频段'],
    ['3001', '3', '音擎频段'],
    ['12001', '102', '独家重映'],
    ['13001', '103', '音擎回响'],
    ['1001', '1', '常驻频段'],
    ['5001', '5', '邦布频段']
];

const channelNames = Object.fromEntries(basePools.map(([, type, name]) => [type, name]));
const slotAliases = { '2003': '2', '2012': '2', '3012': '3' };

function getZzzPoolRequests(activeUrl, cachedUrls) {
    const active = new URL(activeUrl);
    const activeTimestamp = Number(active.searchParams.get('timestamp')) || 0;
    const requests = new Map(basePools.map(([type, realType, name]) => [type, { type, realType, name }]));
    for (const cached of cachedUrls) {
        const url = new URL(cached);
        if (url.searchParams.get('game_biz') !== active.searchParams.get('game_biz')) continue;
        const type = url.searchParams.get('gacha_type');
        const realType = url.searchParams.get('real_gacha_type');
        if (!/^\d{1,8}$/.test(type) || !/^\d{1,6}$/.test(realType) || requests.has(type)) continue;
        const timestamp = Number(url.searchParams.get('timestamp')) || 0;
        const params = {};
        if (timestamp && Math.abs(timestamp - activeTimestamp) <= 86400) {
            for (const key of ['gacha_id', 'init_log_gacha_type', 'init_log_gacha_base_type']) {
                if (url.searchParams.has(key)) params[key] = url.searchParams.get(key);
            }
        }
        // The slot is a request parameter. Multiple slots may belong to one channel.
        const name = channelNames[realType] || '其他频段';
        requests.set(type, { type, realType, name, params, optional: true });
    }
    // Finish a channel before starting the next. Keep the primary request first:
    // its first page has already been fetched when selecting the endpoint.
    const channels = new Map();
    for (const request of requests.values()) {
        if (!channels.has(request.realType)) channels.set(request.realType, []);
        channels.get(request.realType).push(request);
    }
    return [...channels.values()].flat();
}

function zzzChannelName(type) {
    return channelNames[slotAliases[type] || type] || type;
}

module.exports = { getZzzPoolRequests, zzzChannelName };
