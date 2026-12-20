const { get } = require('axios');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { getZzzPoolRequests } = require('./zzzPools');

const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_AUTOMATIC_WAIT = 30000;
// Keep five records per page and a single in-flight request. Count network time
// toward the interval. After throttling, recover gradually instead of staying slow
// until the whole application is restarted.
const normalInterval = 320;
const minimumInterval = 280;
let requestInterval = normalInterval;
let successes = 0;
let nextRequestAt = 0;
let requestQueue = Promise.resolve();

function poolUrl(base, { type, realType, params }) {
    const url = new URL(base);
    const query = url.searchParams;
    query.delete('begin_id');
    query.set('size', '5');
    query.set('gacha_type', type);
    query.set('real_gacha_type', realType);
    for (const [key, value] of Object.entries(params || {})) query.set(key, value);
    return url;
}

function requestPage(url) {
    const href = url.href;
    const request = requestQueue.then(() => readPage(href));
    requestQueue = request.catch(() => {});
    return request;
}

function retryAfterMs(value) {
    if (!value) return 0;
    const seconds = Number(value);
    return Number.isFinite(seconds) ? seconds * 1000 : Math.max(0, Date.parse(value) - Date.now()) || 0;
}

function rateLimitError() {
    const error = new Error('调频接口请求过于频繁，请稍后再试。');
    error.code = 'ZZZ_RATE_LIMITED';
    return error;
}

async function readPage(href) {
    for (let retry = 0; ; retry++) {
        const wait = Math.ceil(nextRequestAt - performance.now());
        if (wait > MAX_AUTOMATIC_WAIT) throw rateLimitError();
        if (wait > 0) await delay(wait);
        nextRequestAt = performance.now() + requestInterval;

        let response;
        try {
            response = await get(href, { timeout: 10000, maxRedirects: 0 });
        } catch (error) {
            if (error.response?.status !== 429) {
                throw new Error('无法连接调频记录接口，请检查网络后重试。');
            }
            response = error.response;
        }
        const { data } = response;
        const code = Number(data?.retcode);
        if (response.status === 429 || code === -110) {
            successes = 0;
            requestInterval = 1000;
            const cooldown = Math.max(2000 * (retry + 1), retryAfterMs(response.headers?.['retry-after']));
            nextRequestAt = performance.now() + cooldown;
            if (retry >= MAX_RATE_LIMIT_RETRIES) throw rateLimitError();
            continue;
        }
        if (data?.retcode === 0 && Array.isArray(data.data?.list)) {
            if (++successes >= 12) {
                successes = 0;
                requestInterval = requestInterval > normalInterval
                    ? Math.max(normalInterval, requestInterval - 100)
                    : Math.max(minimumInterval, requestInterval - 20);
            }
            return data.data;
        }
        if ([-101, -100, -109].includes(code)
            || (code === -1 && /auth\s*key.*(?:time\s*out|expir|invalid)|authkey.*(?:过期|失效)/i.test(data?.message || ''))) {
            const error = new Error('调频记录链接已失效，请在游戏内重新打开调频记录页面后重试。');
            error.code = 'ZZZ_LINK_EXPIRED';
            throw error;
        }
        const error = new Error(Number.isFinite(code) ? `调频接口返回错误 ${code}。` : '调频接口返回的数据格式有误。');
        error.retcode = code;
        throw error;
    }
}

async function selectZzzRequest(playerLogUrl, cachedUrls, loadPage = requestPage) {
    const candidates = playerLogUrl ? [playerLogUrl, ...cachedUrls] : cachedUrls;
    const currentRegion = playerLogUrl?.searchParams.get('game_biz');
    const tried = new Set();
    let expired;
    for (const url of candidates) {
        const region = url.searchParams.get('game_biz');
        const key = url.searchParams.get('authkey');
        if ((currentRegion && region !== currentRegion) || tried.has(key)) continue;
        tried.add(key);
        const pools = getZzzPoolRequests(url, candidates);
        const firstUrl = poolUrl(url, pools[0]);
        firstUrl.searchParams.set('page', '1');
        firstUrl.searchParams.set('end_id', '0');
        try {
            const firstPage = await loadPage(firstUrl);
            return { url: url.href, pools, firstPage };
        } catch (error) {
            if (error.code !== 'ZZZ_LINK_EXPIRED') throw error;
            expired = error;
        }
    }
    throw expired || new Error('没有可用的调频记录链接。请在游戏中打开调频记录页面后重试。');
}

module.exports = { poolUrl, requestPage, selectZzzRequest };
