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
