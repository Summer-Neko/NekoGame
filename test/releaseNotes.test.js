const test = require('node:test');
const assert = require('node:assert/strict');
const { renderReleaseNotes } = require('../src/app/releaseNotes');

test('renders Markdown changelog headings, lists, code and external links', () => {
    const result = renderReleaseNotes('## 更新\n- **功能**\n- `设置`\n\n[项目](https://github.com/Summer-Neko/NekoGame)');
    assert.match(result, /<h2>更新<\/h2>/);
    assert.match(result, /<ul>\s*<li><strong>功能<\/strong><\/li>/);
    assert.match(result, /<code>设置<\/code>/);
    assert.match(result, /href="https:\/\/github.com\/Summer-Neko\/NekoGame"/);
});

test('release notes escape HTML and keep links and images from executing or loading automatically', () => {
    const result = renderReleaseNotes('<script>alert(1)</script>\n\n[bad](javascript:alert%281%29)\n\n![外链图](https://example.org/img.png)');
    assert.match(result, /&lt;script&gt;/);
    assert.match(result, /外链图/);
    assert.doesNotMatch(result, /<script|<img|href="javascript:/i);
    assert.equal(renderReleaseNotes('  '), '');
});

test('shows only release changes and leaves out publication download and usage sections', () => {
    const { renderReleaseChanges } = require('../src/app/releaseNotes');
    const rendered = renderReleaseChanges('## 更新内容\n\n- 恢复历史日志\n\n### 下载方式\n\n- 网盘\n\n### 使用提示\n\n- 备份');
    assert.match(rendered, /恢复历史日志/);
    assert.doesNotMatch(rendered, /网盘|备份|下载方式/);
    assert.match(renderReleaseChanges('- 修复更新提示'), /修复更新提示/);
    assert.match(renderReleaseChanges('## 本次更新\n\n### 界面\n\n- 优化布局'), /优化布局/);
});
