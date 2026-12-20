// better-sqlite3 is built for Electron's Node ABI, not necessarily the host's.
const { spawnSync } = require('node:child_process');
const result = spawnSync(require('electron'), ['--test', ...process.argv.slice(2)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true, stdio: 'inherit'
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
