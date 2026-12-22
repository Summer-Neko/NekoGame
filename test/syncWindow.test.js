const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('sync settings window loads its close animation helper and exposes the preload API', () => {
    const html = fs.readFileSync(path.join(__dirname, '../src/pages/modalPages/dataSyncWindow.html'), 'utf8');
    assert.match(html, /<script src="\.\.\/\.\.\/js\/tools\/modalManager\.js"><\/script>/);
    assert.match(html, /closePanelWindow\(\(\) => window\.electronAPI\.send\('closeDataSyncWindow'\)\)/);
    const ipc = fs.readFileSync(path.join(__dirname, '../src/app/uploadData/uploadDataIpc.js'), 'utf8');
    assert.match(ipc, /sandbox:\s*false/);
});
