const MarkdownIt = require('markdown-it');

const markdown = new MarkdownIt({ html: false });
markdown.validateLink = url => /^https?:\/\//i.test(url);
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content);

function renderReleaseNotes(notes) {
    if (typeof notes !== 'string' || !notes.trim()) return '';
    return markdown.render(notes.slice(0, 65536));
}

module.exports = { renderReleaseNotes };
