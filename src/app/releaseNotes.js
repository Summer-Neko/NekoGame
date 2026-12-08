const MarkdownIt = require('markdown-it');

const markdown = new MarkdownIt({ html: false });
markdown.validateLink = url => /^https?:\/\//i.test(url);
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content);

function renderReleaseNotes(notes) {
    if (typeof notes !== 'string' || !notes.trim()) return '';
    return markdown.render(notes.slice(0, 65536));
}

function renderReleaseChanges(notes) {
    if (typeof notes !== 'string' || !notes.trim()) return '';
    const text = notes.slice(0, 65536);
    const tokens = markdown.parse(text, {});
    let firstLine = 0;
    let headingLevel;
    let lastLine = text.split(/\r?\n/).length;
    for (let index = 0; index < tokens.length; index++) {
        const heading = tokens[index];
        if (heading.type !== 'heading_open' || heading.level !== 0) continue;
        const title = tokens[index + 1].content.trim();
        const level = Number(heading.tag.slice(1));
        if (headingLevel == null && /^(更新内容|本次更新|更新日志|what['’]s (new|changed)|changes|release notes)$/i.test(title)) {
            firstLine = heading.map[1];
            headingLevel = level;
        } else if (/^(下载(?:方式|链接)?|安装(?:方法|说明)?|使用提示|提示|downloads?|installation|usage notes)$/i.test(title)
            || (headingLevel != null && level <= headingLevel)) {
            lastLine = heading.map[0];
            break;
        }
    }
    return renderReleaseNotes(text.split(/\r?\n/).slice(firstLine, lastLine).join('\n'));
}

module.exports = { renderReleaseNotes, renderReleaseChanges };
