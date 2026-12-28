// 白银之城 B 服破幕记录捕获。
//
// B 服使用 B 站 PCGameSDK 登录，不会把 HeSDK onekey 写入本地文件，但游戏内
// 破幕记录页面仍使用国服 gacha 域名。这里在本机启动一个只解密该域名的
// 临时 HTTPS 代理，捕获页面里的短期 Bearer token，再按现有分页逻辑拉取记录。
// 代理设置、临时 CA 和 token 都只在同步会话期间存在，结束或异常退出后恢复。
'use strict';

const { app } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const tls = require('node:tls');
const http = require('node:http');
const https = require('node:https');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const forge = require('node-forge');
const { fetchPage } = require('./silverHeSdk');
const { POOL_DEFS, POOL_ORDER, normalizeLevel } = require('./silverPools');

const execFileAsync = promisify(execFile);
const TARGET_HOST = 'pd-release-cn-gacha.happyelement.com.cn';
const GACHA_LIST_PATH = '/server/index.php/gacha/get_list';
const INTERNET_SETTINGS_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
const BACKUP_NAME = 'silver-bili-capture-backup.json';
const CERT_NAME = 'silver-bili-capture-ca.cer';
const MAX_CAPTURE_BODY = 2 * 1024 * 1024;
const MAX_PAGE = 1000;
const REGISTRY_NAMES = ['ProxyEnable', 'ProxyServer', 'ProxyOverride', 'AutoConfigURL'];
const DEBUG = process.env.NEKO_DEBUG_SILVER_BILI === '1';

class SilverBiliCaptureError extends Error {
    constructor(message, code = 'capture') {
        super(message);
        this.name = 'SilverBiliCaptureError';
        this.code = code;
    }
}

function pathsFor(userDataDir) {
    const dir = userDataDir || app.getPath('userData');
    return { dir, backup: path.join(dir, BACKUP_NAME), cert: path.join(dir, CERT_NAME) };
}

function psQuote(value) {
    return "'" + String(value).replace(/'/g, "''") + "'";
}

async function runPowerShell(script, timeout = 30000) {
    try {
        const result = await execFileAsync('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
            "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; " + script
        ], { windowsHide: true, timeout, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
        return result.stdout;
    } catch (error) {
        const detail = String(error?.stderr || error?.message || '').replace(/\s+/g, ' ').slice(-240);
        throw new SilverBiliCaptureError('无法更改 Windows 网络或证书设置。' + (detail ? ' ' + detail : ''));
    }
}

async function regAdd(name, type, value) {
    await execFileAsync('reg.exe', ['add', INTERNET_SETTINGS_KEY, '/v', name, '/t', type, '/d', String(value), '/f'],
        { windowsHide: true, encoding: 'utf8' });
}

async function regDelete(name) {
    try {
        await execFileAsync('reg.exe', ['query', INTERNET_SETTINGS_KEY, '/v', name],
            { windowsHide: true, encoding: 'utf8' });
    } catch {
        // 值不存在时无需删除。先 query 再 delete，避免依赖不同语言下的报错文本。
        return;
    }
    await execFileAsync('reg.exe', ['delete', INTERNET_SETTINGS_KEY, '/v', name, '/f'],
        { windowsHide: true, encoding: 'utf8' });
}

async function readProxySettings() {
    const script = [
        "$p = Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'",
        '$r = @{}',
        `foreach ($n in @(${REGISTRY_NAMES.map(name => psQuote(name)).join(', ')})) {`,
        '    $v = $p.PSObject.Properties[$n]',
        '    if ($null -ne $v) { $r[$n] = @{ present = $true; value = $v.Value } }',
        '    else { $r[$n] = @{ present = $false } }',
        '}',
        '$r | ConvertTo-Json -Compress -Depth 5'
    ].join('\n');
    const stdout = await runPowerShell(script);
    try {
        return JSON.parse(stdout.trim());
    } catch {
        throw new SilverBiliCaptureError('读取 Windows 代理设置失败。');
    }
}

async function restoreProxySettings(previous) {
    for (const name of REGISTRY_NAMES) {
        const saved = previous?.[name];
        if (saved?.present) {
            await regAdd(name, name === 'ProxyEnable' ? 'REG_DWORD' : 'REG_SZ', saved.value ?? '');
        } else {
            await regDelete(name);
        }
    }
    await notifyInternetSettings();
}

async function notifyInternetSettings() {
    const script = [
        "$type = @'",
        'using System;',
        'using System.Runtime.InteropServices;',
        'public static class NekoWinInet {',
        '    [DllImport("wininet.dll", SetLastError = true)]',
        '    private static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);',
        '    public static void Refresh() {',
        '        InternetSetOption(IntPtr.Zero, 39, IntPtr.Zero, 0);',
        '        InternetSetOption(IntPtr.Zero, 37, IntPtr.Zero, 0);',
        '    }',
        '}',
        "'@",
        'Add-Type -TypeDefinition $type',
        '[NekoWinInet]::Refresh()'
    ].join('\n');
    await runPowerShell(script);
}

function parseUpstreamProxy(previous) {
    if (Number(previous?.ProxyEnable?.value) !== 1) return null;
    let server = String(previous?.ProxyServer?.value ?? '').trim();
    if (!server) return null;
    if (server.includes('=')) {
        const parts = {};
        for (const part of server.split(';')) {
            const index = part.indexOf('=');
            if (index > 0) parts[part.slice(0, index).trim().toLowerCase()] = part.slice(index + 1).trim();
        }
        server = parts.https || parts.http || '';
        if (!server) {
            throw new SilverBiliCaptureError('当前系统代理不是 HTTP/HTTPS 代理，无法在同步期间自动串联。请先关闭现有代理后再试。', 'proxy');
        }
    }
    server = server.replace(/^https?:\/\//i, '').split('/')[0];
    if (server.includes('@')) {
        throw new SilverBiliCaptureError('当前系统代理需要账号密码，暂时无法自动串联。请先关闭现有代理后再试。', 'proxy');
    }
    const match = server.startsWith('[')
        ? /^\[([^\]]+)\]:(\d+)$/.exec(server)
        : /^([^:]+):(\d+)$/.exec(server);
    const port = Number(match?.[2]);
    if (!match || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new SilverBiliCaptureError('当前系统代理地址无法识别，无法在同步期间自动串联。请先关闭现有代理后再试。', 'proxy');
    }
    return { host: match[1], port };
}

async function installRootCertificate(certPath) {
    const script = [
        `$c = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2(${psQuote(certPath)})`,
        "$s = [System.Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')",
        '$s.Open([System.Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)',
        'try { $s.Add($c) } finally { $s.Close() }'
    ].join('\n');
    await runPowerShell(script);
}

async function removeRootCertificate(thumbprint) {
    if (!/^[0-9A-F]{40}$/i.test(String(thumbprint || ''))) return;
    const script = [
        "$s = [System.Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')",
        '$s.Open([System.Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)',
        'try {',
        `    $found = $s.Certificates.Find([System.Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint, ${psQuote(thumbprint)}, $false)`,
        '    foreach ($cert in $found) { $s.Remove($cert) }',
        '} finally { $s.Close() }'
    ].join('\n');
    await runPowerShell(script);
}

async function readBackup(target) {
    try {
        return JSON.parse(await fs.readFile(target.backup, 'utf8'));
    } catch (error) {
        if (error?.code === 'ENOENT') return null;
        throw new SilverBiliCaptureError('临时网络设置备份损坏，请检查应用数据目录。');
    }
}

async function removeRecoveryFiles(target) {
    await fs.rm(target.backup, { force: true });
    await fs.rm(target.cert, { force: true });
}

/**
 * 恢复上一次崩溃/被强制结束前留下的系统代理和临时证书。
 * 现在/以前都没有代理会话时直接返回 false。
 */
async function recoverSilverBiliCapture({ userDataDir } = {}) {
    if (process.platform !== 'win32') return false;
    const target = pathsFor(userDataDir);
    const backup = await readBackup(target);
    if (!backup) return false;
    await restoreProxySettings(backup.previous);
    await removeRootCertificate(backup.thumbprint);
    await removeRecoveryFiles(target);
    return true;
}

function makeSerial() {
    return crypto.randomBytes(16).toString('hex');
}

function makeCertificatePair() {
    const caKeys = forge.pki.rsa.generateKeyPair(2048);
    const leafKeys = forge.pki.rsa.generateKeyPair(2048);
    const now = Date.now();
    const caCert = forge.pki.createCertificate();
    caCert.publicKey = caKeys.publicKey;
    caCert.serialNumber = makeSerial();
    caCert.validity.notBefore = new Date(now - 3600 * 1000);
    caCert.validity.notAfter = new Date(now + 48 * 3600 * 1000);
    const caName = [{ name: 'commonName', value: 'NekoGame Silver BILI Temp CA' }];
    caCert.setSubject(caName);
    caCert.setIssuer(caName);
    caCert.setExtensions([
        { name: 'basicConstraints', cA: true, pathLenConstraint: 0, critical: true },
        { name: 'keyUsage', digitalSignature: true, keyCertSign: true, cRLSign: true, critical: true },
        { name: 'subjectKeyIdentifier' }
    ]);
    caCert.sign(caKeys.privateKey, forge.md.sha256.create());

    const leafCert = forge.pki.createCertificate();
    leafCert.publicKey = leafKeys.publicKey;
    leafCert.serialNumber = makeSerial();
    leafCert.validity.notBefore = new Date(now - 3600 * 1000);
    leafCert.validity.notAfter = new Date(now + 48 * 3600 * 1000);
    leafCert.setSubject([{ name: 'commonName', value: TARGET_HOST }]);
    leafCert.setIssuer(caCert.subject.attributes);
    leafCert.setExtensions([
        { name: 'basicConstraints', cA: false, critical: true },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
        { name: 'extKeyUsage', serverAuth: true },
        { name: 'subjectAltName', altNames: [{ type: 2, value: TARGET_HOST }] },
        { name: 'subjectKeyIdentifier' }
    ]);
    leafCert.sign(caKeys.privateKey, forge.md.sha256.create());

    const caCertPem = forge.pki.certificateToPem(caCert);
    const caDer = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(caCert)).getBytes(), 'binary');
    return {
        caCertPem,
        caDer,
        leafKeyPem: forge.pki.privateKeyToPem(leafKeys.privateKey),
        leafCertPem: forge.pki.certificateToPem(leafCert),
        thumbprint: crypto.createHash('sha1').update(caDer).digest('hex').toUpperCase()
    };
}

function parseCapturedRedirect(rawUrl) {
    try {
        const url = new URL(rawUrl, 'https://' + TARGET_HOST);
        if (url.pathname !== '/gacha/redirect') return null;
        const poolId = String(url.searchParams.get('pool_id') || '');
        const roleId = String(url.searchParams.get('role_id') || '');
        if (!POOL_DEFS[poolId] || !/^\d{1,24}$/.test(roleId)) return null;
        return { poolId, roleId };
    } catch {
        return null;
    }
}

function parseCapturedAccessToken(text) {
    const match = String(text || '').match(/GACHA_ACCESS_TOKEN\s*=\s*"([^"]*)"/);
    return match ? match[1] : null;
}

async function connectTcp(host, port, timeout = 10000) {
    return await new Promise((resolve, reject) => {
        const socket = net.connect({ host, port });
        const timer = setTimeout(() => {
            socket.destroy();
            reject(new Error('connect timeout'));
        }, timeout);
        socket.once('connect', () => { clearTimeout(timer); resolve(socket); });
        socket.once('error', error => { clearTimeout(timer); reject(error); });
    });
}

async function connectViaUpstream(upstream, host, port) {
    const socket = await connectTcp(upstream.host, upstream.port);
    return await new Promise((resolve, reject) => {
        let buffer = Buffer.alloc(0);
        const timer = setTimeout(() => { cleanup(); socket.destroy(); reject(new Error('upstream connect timeout')); }, 15000);
        const cleanup = () => { clearTimeout(timer); socket.off('data', onData); socket.off('error', onError); };
        const onError = error => { cleanup(); reject(error); };
        const onData = chunk => {
            buffer = Buffer.concat([buffer, chunk]);
            const end = buffer.indexOf('\r\n\r\n');
            if (end < 0) return;
            const head = buffer.subarray(0, end).toString('latin1');
            if (!/^HTTP\/1\.[01]\s+200\b/.test(head)) {
                cleanup(); socket.destroy(); reject(new Error('upstream proxy refused tunnel')); return;
            }
            cleanup();
            const rest = buffer.subarray(end + 4);
            if (rest.length) socket.unshift(rest);
            resolve(socket);
        };
        socket.on('data', onData);
        socket.once('error', onError);
        socket.write('CONNECT ' + host + ':' + port + ' HTTP/1.1\r\nHost: ' + host + ':' + port + '\r\nConnection: keep-alive\r\n\r\n');
    });
}

function decodeCapturedBody(buffer, encoding) {
    try {
        const name = String(encoding || '').toLowerCase();
        if (name.includes('gzip')) return zlib.gunzipSync(buffer).toString('utf8');
        if (name.includes('br')) return zlib.brotliDecompressSync(buffer).toString('utf8');
        if (name.includes('deflate')) return zlib.inflateSync(buffer).toString('utf8');
        return buffer.toString('utf8');
    } catch {
        return '';
    }
}

function debugLog(...args) {
    if (DEBUG) console.error('[silver-bili]', ...args);
}

async function fetchPoolRowsWithToken(token, poolId, { fetchImpl } = {}) {
    const definition = POOL_DEFS[String(poolId)];
    if (!definition) throw new SilverBiliCaptureError('无法识别破幕记录卡池。');
    const rows = [];
    const seenCursors = new Set();
    let page = 1;
    let cursor = '';
    while (true) {
        const json = await fetchPage(token, page, cursor, { fetchImpl, gachaHost: TARGET_HOST });
        const data = json?.data;
        if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.log_data)) {
            throw new SilverBiliCaptureError('破幕记录分页格式异常，请重新打开记录页再试。');
        }
        for (const row of data.log_data) {
            if (!row || typeof row !== 'object' || Array.isArray(row) || normalizeLevel(row.level) === null) {
                throw new SilverBiliCaptureError('破幕记录星级异常，请重新打开记录页再试。');
            }
            rows.push({
                pool_id: String(poolId),
                pool_type_name: String(row.pool_type_name ?? ''),
                item_name: String(row.item_name ?? ''),
                item_type_name: String(row.item_type_name ?? ''),
                date: String(row.date ?? ''),
                level: Number(row.level),
                seen_order: rows.length
            });
        }
        const next = data.next_cursor;
        if (!data.log_data.length && (page > 1 || (next !== null && next !== undefined && next !== '' && next !== 0))) {
            throw new SilverBiliCaptureError('破幕记录分页意外中断，请重新打开记录页再试。');
        }
        if (next === null || next === undefined || next === '' || next === 0) break;
        if (seenCursors.has(String(next))) throw new SilverBiliCaptureError('破幕记录分页游标重复。');
        seenCursors.add(String(next));
        cursor = String(next);
        page++;
        if (page > MAX_PAGE) throw new SilverBiliCaptureError('破幕记录页数异常。');
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    return rows;
}

function initialState() {
    return {
        uid: '',
        capturing: true,
        finished: false,
        message: '请回到游戏，在任意卡池打开一次「破幕记录」。首次打开可能需要几秒。',
        pools: POOL_ORDER.map(id => ({
            id, name: POOL_DEFS[id].name, status: 'waiting', count: 0, message: ''
        }))
    };
}

class SilverBiliCaptureSession {
    constructor({ certificates, upstream, onProgress, onPool }) {
        this.certificates = certificates;
        this.upstream = upstream;
        this.onProgress = onProgress || (() => {});
        this.onPool = onPool || (async () => ({ inserted: 0, total: 0 }));
        this.state = initialState();
        this.server = null;
        this.httpsServer = null;
        this.port = 0;
        this.sockets = new Set();
        this.stopped = false;
        this.stopPromise = null;
        this.tasks = new Set();
        this.handledTokens = new Set();
        this.pending = null;
        this.sawRedirect = false;
        this.hintTimer = null;
        this.saved = new Map();
        this.finished = new Promise(resolve => { this.resolveFinished = resolve; });
    }

    snapshot() {
        return JSON.parse(JSON.stringify(this.state));
    }

    report() {
        if (this.stopped) return;
        try { this.onProgress(this.snapshot()); } catch { /* UI 已关闭时忽略 */ }
    }

    pool(poolId) {
        return this.state.pools.find(pool => pool.id === String(poolId));
    }

    async startServer() {
        const options = {
            key: this.certificates.leafKeyPem,
            cert: this.certificates.leafCertPem,
            ca: this.certificates.caCertPem,
            ALPNProtocols: ['http/1.1']
        };
        this.secureContext = tls.createSecureContext(options);
        this.httpsServer = https.createServer(options, (req, res) => this.handleTargetRequest(req, res));
        this.httpsServer.on('clientError', (error, socket) => {
            debugLog('clientError', error?.code || error?.message);
            socket?.destroy?.();
        });
        this.server = http.createServer((req, res) => this.handlePlainRequest(req, res));
        this.server.on('connect', (req, clientSocket, head) => {
            void this.handleConnect(req, clientSocket, head);
        });
        this.server.on('clientError', (error, socket) => {
            debugLog('proxyError', error?.code || error?.message);
            socket?.destroy?.();
        });
        await new Promise((resolve, reject) => {
            const onError = error => { this.server.off('listening', onListening); reject(error); };
            const onListening = () => { this.server.off('error', onError); resolve(); };
            this.server.once('error', onError);
            this.server.once('listening', onListening);
            this.server.listen(0, '127.0.0.1');
        });
        this.port = this.server.address().port;
        return this.port;
    }

    rememberPending(value) {
        if (!value) return;
        this.sawRedirect = true;
        this.pending = value;
        const pool = this.pool(value.poolId);
        if (pool && pool.status === 'waiting') {
            pool.status = 'waiting_page';
            pool.message = '已检测到卡池，正在等待记录页面…';
        }
        if (this.state.uid !== value.roleId) this.state.uid = value.roleId;
        this.report();
    }

    handleUpstreamRequest(url) {
        if (!this.upstream) return null;
        if (url.protocol === 'https:') return null;
        return this.upstream;
    }

    handlePlainRequest(req, res) {
        let target;
        try {
            target = new URL(req.url, 'http://' + TARGET_HOST);
        } catch {
            res.writeHead(400); res.end(); return;
        }
        const headers = { ...req.headers };
        delete headers['proxy-connection'];
        const upstream = this.handleUpstreamRequest(target);
        const options = upstream
            ? { host: upstream.host, port: upstream.port, path: target.href, method: req.method, headers }
            : { protocol: target.protocol, hostname: target.hostname, port: target.port || 80, path: target.pathname + target.search, method: req.method, headers };
        const outbound = http.request(options, upstreamRes => {
            res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
            upstreamRes.pipe(res);
        });
        outbound.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
        req.pipe(outbound);
    }

    async handleConnect(req, clientSocket, head) {
        this.sockets.add(clientSocket);
        clientSocket.on('close', () => this.sockets.delete(clientSocket));
        clientSocket.on('error', () => {});
        const match = /^\[?([^\]]+)\]?:(\d+)$/.exec(String(req.url || ''));
        const host = match?.[1] || '';
        const port = Number(match?.[2]);
        if (!host || !Number.isInteger(port)) {
            clientSocket.write('HTTP/1.1 400 Bad Request\r\n\r\n'); clientSocket.destroy(); return;
        }
        if (host.toLowerCase() !== TARGET_HOST || port !== 443) {
            try {
                const upstream = this.upstream
                    ? await connectViaUpstream(this.upstream, host, port)
                    : await connectTcp(host, port);
                if (this.stopped || clientSocket.destroyed) { upstream.destroy(); return; }
                this.sockets.add(upstream);
                upstream.on('close', () => this.sockets.delete(upstream));
                clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
                if (head?.length) upstream.write(head);
                upstream.pipe(clientSocket);
                clientSocket.pipe(upstream);
            } catch (error) {
                debugLog('tunnelError', error?.code || error?.message);
                if (!clientSocket.destroyed) {
                    clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
                    clientSocket.destroy();
                }
            }
            return;
        }

        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head?.length) clientSocket.unshift(head);
        // https.Server 自带 TLS 握手；把原始 CONNECT 后的 socket 交给它即可。
        clientSocket.removeAllListeners('error');
        clientSocket.on('error', error => debugLog('tlsSocketError', error?.code || error?.message));
        this.httpsServer.emit('connection', clientSocket);
    }

    handleTargetRequest(req, res) {
        let url;
        try { url = new URL(req.url, 'https://' + TARGET_HOST); } catch { res.writeHead(400); res.end(); return; }
        const referer = parseCapturedRedirect(req.headers.referer);
        if (referer) this.rememberPending(referer);
        if (url.pathname === '/gacha/redirect') {
            const info = parseCapturedRedirect(url.href);
            if (info) this.rememberPending(info);
        }
        const headers = { ...req.headers, host: TARGET_HOST, 'accept-encoding': 'identity' };
        delete headers['proxy-connection'];
        delete headers.connection;
        const outbound = https.request({
            host: TARGET_HOST, port: 443, path: req.url, method: req.method, headers, servername: TARGET_HOST
        }, upstreamRes => {
            res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
            const chunks = [];
            let size = 0;
            upstreamRes.on('data', chunk => {
                res.write(chunk);
                if (size < MAX_CAPTURE_BODY) {
                    chunks.push(chunk);
                    size += chunk.length;
                }
            });
            upstreamRes.on('end', () => {
                res.end();
                if (size >= MAX_CAPTURE_BODY) return;
                const body = decodeCapturedBody(Buffer.concat(chunks), upstreamRes.headers['content-encoding']);
                this.inspectCapturedResponse(url, body);
            });
            upstreamRes.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
        });
        outbound.on('error', error => {
            debugLog('targetRequestError', error?.code || error?.message);
            if (!res.headersSent) res.writeHead(502);
            res.end();
        });
        req.pipe(outbound);
    }

    inspectCapturedResponse(url, body) {
        if (!body || !body.includes('GACHA_ACCESS_TOKEN')) return;
        const token = parseCapturedAccessToken(body);
        if (!token) {
            // 页面明确返回空 token（通常是 ticket 已使用或过期）时，让用户重新打开记录页。
            if (this.pending) {
                const pool = this.pool(this.pending.poolId);
                if (pool && pool.status === 'waiting_page') {
                    pool.status = 'error';
                    pool.message = '登录凭证已失效，请在游戏内重新打开该卡池的破幕记录。';
                    this.pending = null;
                    this.report();
                }
            }
            return;
        }
        const info = this.pending;
        if (!info) return;
        this.pending = null;
        const key = crypto.createHash('sha256').update(token).digest('hex');
        if (this.handledTokens.has(key)) return;
        this.handledTokens.add(key);
        const task = this.capturePool(info, token).catch(() => {}).finally(() => this.tasks.delete(task));
        this.tasks.add(task);
    }

    async capturePool(info, tokenText) {
        let token;
        try { token = Buffer.from(tokenText, 'utf8'); } catch { return; }
        const pool = this.pool(info.poolId);
        if (!pool) { token.fill(0); return; }
        pool.status = 'capturing';
        pool.message = '正在读取全部记录…';
        pool.count = 0;
        this.state.uid = info.roleId;
        this.report();
        try {
            const rows = await fetchPoolRowsWithToken(token, info.poolId);
            if (this.stopped) return;
            const saved = await this.onPool({ poolId: info.poolId, uid: info.roleId, rows });
            if (this.stopped) return;
            this.saved.set(info.poolId, { count: rows.length, inserted: Number(saved?.inserted || 0) });
            pool.status = 'done';
            pool.count = rows.length;
            pool.message = rows.length ? '已获取 ' + rows.length + ' 条' : '没有记录';
            this.state.message = '已获取「' + pool.name + '」。可以继续在游戏内打开其他卡池的破幕记录。';
            this.report();
        } catch (error) {
            if (this.stopped) return;
            pool.status = 'error';
            pool.message = error instanceof SilverBiliCaptureError
                ? error.message
                : '获取失败，请在游戏内重新打开该卡池的破幕记录。';
            this.state.message = '「' + pool.name + '」获取失败，可以重新打开该卡池的记录页重试。';
            this.report();
        } finally {
            token.fill(0);
        }
    }

    async stop() {
        if (this.stopPromise) return this.stopPromise;
        this.stopPromise = this.doStop();
        return this.stopPromise;
    }

    async doStop() {
        this.stopped = true;
        if (this.hintTimer) clearTimeout(this.hintTimer);
        this.hintTimer = null;
        this.state.capturing = false;
        this.state.finished = true;
        const saved = [...this.saved.values()];
        const total = saved.reduce((sum, item) => sum + item.count, 0);
        const inserted = saved.reduce((sum, item) => sum + item.inserted, 0);
        const savedPools = saved.length;
        let message;
        if (!savedPools) message = '已结束同步，未获取到破幕记录。';
        else if (!total) message = '已结束同步，当前账号没有破幕记录。';
        else message = '已结束同步，共获取 ' + total + ' 条破幕记录，新增 ' + inserted + ' 条。';
        const warnings = [];
        try { await this.closeServers(); } catch { warnings.push('临时代理未能完全关闭'); }
        try { await this.releaseSystemChanges(); } catch (error) {
            warnings.push('恢复网络设置或清理临时证书失败：' + (error?.message || '未知错误'));
        }
        if (warnings.length) message += ' 注意：' + warnings.join('；') + '。请重启应用或检查系统代理设置。';
        const result = {
            success: savedPools > 0,
            partial: this.state.pools.some(pool => pool.status !== 'done' && pool.status !== 'waiting'),
            uid: this.state.uid || undefined,
            inserted,
            total,
            message,
            errors: this.state.pools.filter(pool => pool.status === 'error')
                .map(pool => ({ poolId: pool.id, poolName: pool.name, message: pool.message })),
            cleanupWarnings: warnings
        };
        this.state.message = message;
        try { this.onProgress(this.snapshot()); } catch { /* ignore */ }
        if (activeSession === this) activeSession = null;
        this.resolveFinished(result);
        return result;
    }

    async closeServers() {
        for (const socket of this.sockets) {
            try { socket.destroy(); } catch { /* ignore */ }
        }
        this.sockets.clear();
        const close = server => new Promise(resolve => {
            if (!server) return resolve();
            try { server.close(() => resolve()); } catch { resolve(); }
        });
        await Promise.all([close(this.server), close(this.httpsServer)]);
    }

    async releaseSystemChanges() {
        // 这里由 session 外部注入，避免把系统设置逻辑放进采集状态机。
        if (this.release) await this.release();
    }
}

let activeSession = null;
let starting = false;

async function startSilverBiliCapture({ onProgress, onPool, userDataDir } = {}) {
    if (process.platform !== 'win32') throw new SilverBiliCaptureError('B 服自动同步目前只支持 Windows。');
    if (activeSession || starting) throw new SilverBiliCaptureError('B 服同步已经开始，请先结束当前同步。');
    starting = true;
    const target = pathsFor(userDataDir);
    let backupWritten = false;
    let certificates = null;
    let session = null;
    try {
        await fs.mkdir(target.dir, { recursive: true });
        // 启动时通常已经恢复；这里再查一次，避免异常残留状态被新的会话覆盖。
        await recoverSilverBiliCapture({ userDataDir });
        const previous = await readProxySettings();
        if (previous.AutoConfigURL?.present && String(previous.AutoConfigURL.value || '').trim()) {
            throw new SilverBiliCaptureError('检测到系统正在使用自动代理配置（PAC）。为避免影响其他应用，请先关闭自动代理或改用 HTTP 代理后再试。', 'proxy');
        }
        const upstream = parseUpstreamProxy(previous);
        certificates = makeCertificatePair();
        await fs.writeFile(target.cert, certificates.caCertPem, 'utf8');
        await fs.writeFile(target.backup, JSON.stringify({
            version: 1, previous, thumbprint: certificates.thumbprint
        }), 'utf8');
        backupWritten = true;
        session = new SilverBiliCaptureSession({ certificates, upstream, onProgress, onPool });
        session.release = async () => {
            await restoreProxySettings(previous);
            await removeRootCertificate(certificates.thumbprint);
            await removeRecoveryFiles(target);
        };
        await installRootCertificate(target.cert);
        await session.startServer();
        await regAdd('ProxyEnable', 'REG_DWORD', 1);
        await regAdd('ProxyServer', 'REG_SZ', '127.0.0.1:' + session.port);
        await regAdd('ProxyOverride', 'REG_SZ', '<local>');
        await regDelete('AutoConfigURL');
        await notifyInternetSettings();
        activeSession = session;
        session.hintTimer = setTimeout(() => {
            if (session.stopped || session.sawRedirect) return;
            session.state.message = '还没有捕获到记录页。请确认已回到 B 服游戏内并打开「破幕记录」；如开启了加速器、TUN 或代理，可能绕过了系统代理。';
            session.report();
        }, 15000);
        session.hintTimer.unref?.();
        // startServer 之后如果刚好被停止，仍应把系统恢复交给 stop 处理。
        if (session.stopped) await session.stop();
        if (!session.stopped) {
            try { session.report(); } catch { /* ignore */ }
        }
        return session;
    } catch (error) {
        if (session) {
            try { await session.closeServers(); } catch { /* ignore */ }
        }
        if (backupWritten) {
            try { await recoverSilverBiliCapture({ userDataDir }); } catch { /* 下次启动再恢复 */ }
        }
        if (error instanceof SilverBiliCaptureError) throw error;
        throw new SilverBiliCaptureError('无法启动 B 服破幕记录同步：' + (error?.message || '未知错误'));
    } finally {
        starting = false;
        if (!activeSession && session?.stopped === false) {
            // 启动失败但会话对象可能已写入文件；由 recover 处理。
        }
    }
}

function hasActiveSilverBiliCapture() {
    return Boolean(activeSession);
}

async function shutdownSilverBiliCapture() {
    const session = activeSession;
    if (!session) return;
    await session.stop();
}

module.exports = {
    TARGET_HOST,
    SilverBiliCaptureError,
    parseCapturedRedirect,
    parseCapturedAccessToken,
    makeCertificatePair,
    fetchPoolRowsWithToken,
    recoverSilverBiliCapture,
    startSilverBiliCapture,
    hasActiveSilverBiliCapture,
    shutdownSilverBiliCapture
};
