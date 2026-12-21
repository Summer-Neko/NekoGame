const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let child = null;
let tempDir = null;
let desiredPaths = [];
let lastKey = '';
let stopping = false;
let runningIds = null;

function normalizePaths(paths) {
    return [...new Set((paths || [])
        .filter(item => typeof item === 'string' && item.trim())
        .map(item => item.trim()))].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

function cleanupTemp(folder) {
    if (!folder) return;
    try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* 下次清理 */ }
}

function ensureHelper() {
    if (child && child.exitCode === null && !child.killed) return child;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'neko-background-mute-'));
    const script = path.join(tempDir, 'backgroundMuteHelper.ps1');
    fs.copyFileSync(path.join(__dirname, 'backgroundMuteHelper.ps1'), script);
    const stderr = [];
    const proc = spawn('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script
    ], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    child = proc;
    const folder = tempDir;
    proc.stderr.on('data', chunk => {
        stderr.push(chunk.toString('utf8'));
        if (stderr.length > 20) stderr.shift();
    });
    proc.stdin.on('error', () => { /* 助手退出时忽略 EPIPE */ });
    const finish = () => {
        if (child === proc) child = null;
        cleanupTemp(folder);
        if (!stopping && proc.exitCode && proc.exitCode !== 0) {
            console.error('后台静音助手异常退出:', stderr.join('').trim().slice(-1000));
        }
    };
    proc.once('error', finish);
    proc.once('exit', finish);
    return proc;
}

function stopBackgroundMute() {
    stopping = true;
    desiredPaths = [];
    lastKey = '';
    if (child) {
        const proc = child;
        child = null;
        try { proc.stdin.end(); } catch { /* 已退出 */ }
    }
}

function setBackgroundMuteTargets(paths) {
    if (process.platform !== 'win32') return;
    const normalized = normalizePaths(paths);
    const key = JSON.stringify(normalized);
    if (key === lastKey && (child || !normalized.length)) return;
    lastKey = key;
    desiredPaths = normalized;
    stopping = false;
    if (!normalized.length) {
        stopBackgroundMute();
        return;
    }
    const proc = ensureHelper();
    if (proc?.stdin?.writable) proc.stdin.write(JSON.stringify({ paths: normalized }) + '\n');
}

function syncBackgroundMute() {
    if (process.platform !== 'win32') return;
    try {
        const { db } = require('./database');
        const rows = db.prepare('SELECT id, path FROM games WHERE background_mute = 1 AND path <> ?').all('');
        const active = runningIds === null ? [] : rows.filter(row => runningIds.has(row.id));
        setBackgroundMuteTargets(active.map(row => row.path));
    } catch (error) {
        console.error('同步后台静音设置失败:', error.message);
    }
}

function updateBackgroundMuteRunning(statuses) {
    if (process.platform !== 'win32') return;
    runningIds = new Set((Array.isArray(statuses) ? statuses : [])
        .filter(status => status?.isRunning || status?.starting)
        .map(status => status.id));
    syncBackgroundMute();
}

module.exports = { setBackgroundMuteTargets, syncBackgroundMute, updateBackgroundMuteRunning, stopBackgroundMute };
