const { spawn, execFile } = require('node:child_process');
const { createInterface } = require('node:readline');
const { promisify } = require('node:util');
const path = require('node:path').win32;

// One long-lived reader. Game names travel as JSON on stdin, never as shell code.
const probe = `
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
while ($null -ne ($line = [Console]::ReadLine())) {
    $wanted = @{}
    foreach ($name in (ConvertFrom-Json -InputObject $line)) { $wanted[$name] = 1 }
    $found = @()
    foreach ($p in [Diagnostics.Process]::GetProcesses()) {
        try {
            $name = $p.ProcessName + '.exe'
            if (!$wanted.ContainsKey($name)) { continue }
            $file = $null
            try { $file = $p.MainModule.FileName } catch {}
            $found += @{ name=$name; file=$file }
        } catch {} finally { $p.Dispose() }
    }
    [Console]::WriteLine((ConvertTo-Json -InputObject $found -Compress))
}`;

let child;
let pending;
function stopReader() {
    child?.kill();
    child = null;
}

function snapshot(names) {
    return new Promise((resolve, reject) => {
        if (!child) {
            const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', probe],
                { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
            child = proc;
            function fail() {
                if (child !== proc) return;
                stopReader();
                pending?.(null);
            }
            proc.once('error', fail);
            proc.once('exit', fail);
            proc.stdin.on('error', fail);
            createInterface({ input: proc.stdout }).on('line', line => {
                if (child === proc) pending?.(line);
            });
        }
        const timer = setTimeout(() => pending?.(null), 6000);
        pending = line => {
            clearTimeout(timer);
            pending = null;
            try {
                const rows = JSON.parse(line);
                if (!Array.isArray(rows)) throw new Error('进程列表读取失败');
                resolve(rows);
            } catch (error) {
                stopReader();
                reject(error);
            }
        };
        child.stdin.write(JSON.stringify(names) + '\n');
    });
}

const normalize = file => path.normalize(file).toLowerCase();
function matchProcesses(games, rows) {
    const names = new Map();
    const ids = new Set();
    for (const game of games) {
        const name = path.basename(normalize(game.path));
        if (!names.has(name)) names.set(name, []);
        names.get(name).push(game);
    }
    for (const { name, file } of rows) {
        const candidates = names.get(name.toLowerCase());
        if (!candidates) continue;
        // Elevated processes may not disclose their path. Never guess between duplicates.
        const game = file ? candidates.find(item => normalize(item.path) === normalize(file))
            : candidates.length === 1 && candidates[0];
        if (game) ids.add(game.id);
    }
    return ids;
}

async function runningIds(games) {
    if (!games.length) return new Set();
    let rows;
    try {
        rows = await snapshot(games.map(game => path.basename(game.path)));
    } catch {
        const { stdout } = await promisify(execFile)('tasklist.exe', ['/FO', 'CSV', '/NH'],
            { windowsHide: true, timeout: 5000, maxBuffer: 4194304 });
        rows = [...stdout.matchAll(/^"([^"]+)","\d+"/gm)].map(match => ({ name: match[1] }));
        if (!rows.length) throw new Error('无法获取进程列表');
    }
    return matchProcesses(games, rows);
}

module.exports = { runningIds, stopReader, matchProcesses };
