const catalog = 'https://raw.githubusercontent.com/Summer-Neko/NekoGame-Art/main/data/';
const rail = 'https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/';
const assets = 'https://static.nanoka.cc/assets/';
const encore = 'https://api.encore.moe/resource/Data/Game/Aki/UI/UIResources/Common/Image/IconRoleHead150/T_IconRoleHead150_';
const silverWiki = 'https://sp.csxylic.com/';
const games = ['zzz', 'genshin', 'starRail', 'wuWa', 'silver'];

// Only mirror known public GitHub paths. Never forward renderer-supplied URLs.
async function download(url, limit, progress) {
    const mirror = url.startsWith(catalog)
        ? url.replace(catalog, 'https://cdn.jsdelivr.net/gh/Summer-Neko/NekoGame-Art@main/data/')
        : url.startsWith(rail) ? url.replace(rail, 'https://cdn.jsdelivr.net/gh/Mar-7th/StarRailRes@master/') : null;
    try {
        return await readLimited(url, limit, mirror ? 4500 : 10000, progress);
    } catch (error) {
        if (!mirror) throw error;
        return readLimited(mirror, limit, 8000, progress);
    }
}

async function readLimited(url, limit, timeout, progress) {
    const response = await fetch(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(timeout) });
    if (!response.ok || Number(response.headers.get('content-length')) > limit) {
        await response.body?.cancel();
        throw Error('素材请求失败 ' + response.status);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > limit) throw Error('素材过大');
        chunks.push(chunk);
        progress?.(size, Number(response.headers.get('content-length')));
    }
    return Buffer.concat(chunks);
}

// Only accept identifiers. Neither upstream data nor renderer messages supply arbitrary URLs.
function imageURL(game, id, kind, pile) {
    if (typeof id !== 'string' || !['avatar', 'portrait'].includes(kind)) return null;
    if (game === 'zzz' && kind === 'avatar' && /^b_\d{2,4}$/.test(id))
        return assets + 'zzz/BangbooGarageRole' + id.slice(2) + '.webp';
    if (id.startsWith('w_')) {
        const key = id.slice(2);
        if (game === 'silver' && kind === 'portrait' && /^\d{8}$/.test(key))
            return silverWiki+'icons/Character/Bg/T_Icon_CharacterWeapon_BG_'+key+'.webp';
        if (game === 'starRail' && kind === 'portrait' && /^\d{5,6}$/.test(key))
            return rail + 'image/light_cone_portrait/' + key + '.png';
        if (kind !== 'avatar') return null;
        if (game === 'genshin' && /^UI_EquipIcon_\w{1,60}$/.test(key)) return assets+'gi/'+key+'.webp';
        if (game === 'zzz' && /^Weapon_\w{1,60}$/.test(key)) return assets+'zzz/'+key+'.webp';
        if (game === 'starRail' && /^\d{5,6}$/.test(key)) return rail+'icon/light_cone/'+key+'.png';
        if (game === 'wuWa' && /^_?\d{6,10}(?:_UI)?$/.test(key))
            return 'https://api.encore.moe/resource/Data/Game/Aki/UI/UIResources/Common/Image/IconWeapon/T_IconWeapon'+key+'.webp';
        if (game === 'silver' && /^\d{8}$/.test(key))
            return silverWiki+'icons/Character/CharacterWeapon/T_Icon_CharacterWeapon_'+key+'.webp';
        return null;
    }
    const icon = kind === 'avatar';
    if (game === 'zzz' && /^\d{1,6}$/.test(id))
        return assets + 'zzz/IconRole' + (icon ? 'Crop' : '') + id + '.webp';
    // The player and mannequins have icons, but no wish splash artwork.
    if (game === 'genshin' && !icon && /^(?:Player|Mannequin)(?:Boy|Girl)$/.test(id)) return null;
    if (game === 'genshin' && /^[A-Za-z0-9_]{1,64}$/.test(id))
        return assets + 'gi/' + (icon ? 'UI_AvatarIcon_' : 'UI_Gacha_AvatarIcon_') + id + '.webp';
    if (game === 'silver' && /^\d{4,6}$/.test(id))
        return silverWiki + 'icons/Character/' + (icon ? 'CharacterHead/icon_character_head_' :
            'TransparentIllustration/T_TransparentIllustration_') + id + '.webp';
    if (game === 'wuWa' && !icon && typeof pile === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(pile))
        return 'https://api.encore.moe/resource/Data/Game/Aki/UI/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_' + pile + '.webp';
    if (game === 'wuWa' && icon && /^\d{1,6}(?:_UI)?$/.test(id))
        return (id.endsWith('_UI') ? encore.replaceAll('150', '256') : encore) + id + '.webp';
    if (game === 'starRail' && /^\d{4,6}$/.test(id))
        return rail + (icon ? 'icon/character/' : 'image/character_preview/') + id + '.png';
    return null;
}

function normalizeName(name) {
    return name.normalize('NFKC').toLowerCase().replace(/[\s·・•「」“”'’"\-]/gu, '');
}

function findCharacter(data, name) {
    if (Object.hasOwn(data.items, name)) return data.items[name];
    const key = normalizeName(name);
    if (!key) return null;
    const matches = new Set();
    for (const [alias, id] of Object.entries(data.items)) {
        if (normalizeName(alias) === key) matches.add(id);
    }
    return matches.size === 1 ? [...matches][0] : null;
}

async function fetchIndex(game, request = download) {
    if (!games.includes(game)) throw Error('未知游戏');
    const data = JSON.parse((await request(catalog + game + '.json', 512 * 1024)).toString());
    if (!data?.items || !Object.keys(data.items).length ||
        Object.values(data.bangboos || {}).some(id => !imageURL(game, 'b_' + id, 'avatar')) ||
        Object.values(data.weapons || {}).some(id => !imageURL(game, 'w_' + id, 'avatar')) ||
        Object.values(data.items).some(id => !imageURL(game, id, 'avatar'))) throw Error('角色索引异常');
    return data;
}

function framing(game, configured, portrait = false) {
    if (Array.isArray(configured) && configured.length === 3 && configured.every(Number.isFinite)
        && configured.slice(0, 2).every(n => n >= 0 && n <= 100) && configured[2] >= 100 && configured[2] <= 900) return configured;
    if (game === 'genshin') return [50, 32, 540];
    if (game === 'wuWa') return [50, 34, 460];
    if (portrait && game === 'starRail') return [50, 29, 320];
    if (portrait && game === 'zzz') return [50, 15, 700];
    if (portrait && game === 'silver') return [50, 21, 900];
    if (game === 'silver') return [50, 58, 180];
    return [50, 42, 190];
}

module.exports = { fetchIndex, download, imageURL, games, findCharacter, framing };
