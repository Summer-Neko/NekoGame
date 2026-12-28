const fs = require('node:fs');

const worlds = {
    hk4e: { asia: 'os_asia', hmt: 'os_cht', eu: 'os_euro', na: 'os_usa' },
    hkrpg: { asia: 'prod_official_asia', hmt: 'prod_official_cht', eu: 'prod_official_eur', na: 'prod_official_usa' },
    nap: { asia: 'prod_gf_jp', hmt: 'prod_gf_sg', eu: 'prod_gf_eu', na: 'prod_gf_us' }
};

// 不改写链接中的 game_biz、region 或鉴权参数。缺少分区时只能按客户端筛选。
function matchesRegion(url, game, selected = 'auto') {
    const params = url.searchParams;
    const biz = params.get('game_biz');
    const cn = biz === game + '_cn';
    if (!cn && biz !== game + '_global' && !(game === 'hk4e' && biz === 'hk4e_os')) return false;
    if (selected === 'auto') return true;
    if (selected === 'cn') return cn;
    if (cn) return false;
    return selected === 'global' || (Object.hasOwn(worlds[game], selected)
        && params.get('region') === worlds[game][selected]);
}

function clientLogs(cn, global, selected = 'auto') {
    const paths = selected === 'auto' ? [cn, global] : [selected === 'cn' ? cn : global];
    return paths.flatMap(file => {
        try { return [{ file, modified: fs.statSync(file).mtimeMs }]; }
        catch { return []; }
    }).sort((a, b) => b.modified - a.modified).map(entry => entry.file);
}

function extractWishUrl(cache, game, selected) {
    const entries = cache.split('1/0/');
    for (let i = entries.length - 1; i >= 0; i--) {
        if (!entries[i].includes('authkey=')) continue;
        const urls = entries[i].match(/https:\/\/[\x21-\x7e]+/g) || [];
        for (const text of urls.reverse()) {
            try {
                const url = new URL(text);
                const params = url.searchParams;
                if (!matchesRegion(url, game, selected) || params.get('auth_appid') !== 'webview_gacha'
                    || !params.get('authkey') || url.username || url.password) continue;
                const domain = params.get('game_biz').endsWith('_cn') ? '.mihoyo.com' : '.hoyoverse.com';
                if (url.host.endsWith(domain) && /\/get(?:Ld)?GachaLog(?:V\d+)?$/.test(url.pathname)) return url.href;
            } catch { /* 跳过不完整的缓存键 */ }
        }
    }
    return null;
}

module.exports = { matchesRegion, clientLogs, extractWishUrl };
