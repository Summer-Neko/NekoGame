const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const profiles = {
    test: path.join(appData, 'NekoGame-dev'),
    fresh: path.join(appData, 'NekoGame-dev-fresh')
};
const args = process.argv.slice(2);
const shell = process.env.ComSpec || 'cmd.exe';

function run(command, options = {}) {
    return spawnSync(shell, ['/d', '/s', '/c', command], {
        cwd: root, stdio: 'inherit', ...options
    });
}

function sleep(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function usage() {
    console.log('');
    console.log('用法: start-dev.cmd [test|fresh]');
    console.log(`  test   带测试数据库启动，数据目录: ${profiles.test}`);
    console.log(`  fresh  重新开始，每次启动都会清空: ${profiles.fresh}`);
    console.log('  不带参数时显示选择菜单。');
    console.log('');
}

function writeAll(text) {
    process.stdout.write(text);
}

function ask(question) {
    return new Promise(resolve => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        let settled = false;
        rl.once('close', () => {
            if (!settled) { settled = true; resolve(''); }
        });
        rl.question(question, answer => {
            settled = true;
            rl.close();
            resolve(answer);
        });
    });
}

async function chooseMode() {
    while (true) {
        console.log('');
        console.log('============================================================');
        console.log('  NekoGame 开发模式');
        console.log('============================================================');
        console.log('');
        console.log('  [1] 带测试数据库启动');
        console.log(`      使用 ${profiles.test} 保存测试数据，重启后仍然保留。`);
        console.log('');
        console.log('  [2] 重新开始');
        console.log(`      使用独立的 ${profiles.fresh} 数据目录，`);
        console.log('      每次通过本模式启动都会清空并重新开始。');
        console.log('');
        console.log('  [0] 退出');
        console.log('');
        const raw = (await ask('请选择 [1/2/0]，直接回车默认 1: ')).trim();
        const answer = raw.toLowerCase();
        if (!answer || answer === '1' || answer === 'test') return 'test';
        if (answer === '2' || answer === 'fresh') return 'fresh';
        if (answer === '0' || answer === 'quit') return 'quit';
        console.log('无效选择，请重新输入。');
    }
}

function stopFreshInstances(profile) {
    const command = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "$profile = (Get-Item Env:NEKO_START_PROFILE).Value.ToLowerInvariant()",
        '$all = @(Get-CimInstance Win32_Process)',
        '$byId = @{}',
        'foreach ($p in $all) { $byId[[int]$p.ProcessId] = $p }',
        '$kill = @{}',
        'foreach ($p in $all) {',
        "    if ($p.Name -ne 'electron.exe') { continue }",
        '    $cmdline = [string]$p.CommandLine',
        '    if (!$cmdline.ToLowerInvariant().Contains($profile)) { continue }',
        '    $cur = $p',
        "    while ($null -ne $cur -and $cur.Name -eq 'electron.exe') {",
        '        $kill[[int]$cur.ProcessId] = 1',
        '        $parent = $byId[[int]$cur.ParentProcessId]',
        '        if ($null -eq $parent -or $parent.ProcessId -eq $cur.ProcessId) { break }',
        '        $cur = $parent',
        '    }',
        '}',
        'foreach ($id in $kill.Keys) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }',
        'Write-Output $kill.Count'
    ].join('\n');
    const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
        env: { ...process.env, NEKO_START_PROFILE: profile },
        encoding: 'utf8',
        timeout: 20000
    });
    return result.status === 0 ? Number(String(result.stdout).trim()) || 0 : 0;
}

function removeFreshProfile(profile) {
    if (!fs.existsSync(profile)) return true;
    const stopped = stopFreshInstances(profile);
    if (stopped > 0) console.log('检测到旧的重新开始实例，正在关闭它…');
    if (stopped > 0) sleep(700);
    for (let attempt = 0; attempt < 30; attempt++) {
        try {
            fs.rmSync(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
        } catch { /* 文件可能仍在解锁，稍后重试 */ }
        if (!fs.existsSync(profile)) return true;
        sleep(250);
    }
    return false;
}

function ensureDependencies() {
    if (fs.existsSync(path.join(root, 'node_modules', '.bin', 'electron.cmd'))) return true;
    console.log('未找到依赖，正在执行 npm ci…');
    const result = run('npm ci');
    return result.status === 0;
}

async function main() {
    let mode;
    if (args.length === 0) mode = await chooseMode();
    else {
        const arg = args[0].toLowerCase();
        if (['--help', '-h', 'help'].includes(arg)) {
            usage();
            return 0;
        }
        if (arg === 'test' || arg === '--test') mode = 'test';
        else if (arg === 'fresh' || arg === '--fresh') mode = 'fresh';
        else {
            console.log(`未知参数: ${args[0]}`);
            usage();
            return 0;
        }
    }
    if (mode === 'quit') return 0;
    if (mode === 'fresh') {
        console.log('');
        console.log(`重新开始模式：正在清空开发数据目录 "${profiles.fresh}" ...`);
        if (!removeFreshProfile(profiles.fresh)) {
            console.log(`无法清空 "${profiles.fresh}"。`);
            console.log('请先关闭正在运行的 NekoGame 重新开始实例后重试。');
            return 1;
        }
        console.log('已清空，本次将以全新的空数据库启动。');
    }
    if (!ensureDependencies()) {
        console.log('Development startup failed. Dependencies could not be installed.');
        return 1;
    }
    const result = run('npm start', {
        env: { ...process.env, NEKOGAME_DEV: '1', NEKOGAME_DEV_PROFILE: profiles[mode] }
    });
    if (result.error) {
        console.log('Development startup failed. ' + result.error.message);
        return 1;
    }
    if (result.status !== 0) {
        console.log(`Development startup failed. Exit code: ${result.status ?? 1}`);
        return result.status ?? 1;
    }
    return 0;
}

main().then(code => process.exit(code)).catch(error => {
    console.error(error);
    process.exit(1);
});
