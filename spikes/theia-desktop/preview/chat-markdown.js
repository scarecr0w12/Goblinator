const MarkdownIt = require('markdown-it');
const hljs = require('highlight.js/lib/core');

hljs.registerLanguage('lua', require('highlight.js/lib/languages/lua'));
hljs.registerLanguage('xml', require('highlight.js/lib/languages/xml'));
hljs.registerLanguage('javascript', require('highlight.js/lib/languages/javascript'));
hljs.registerLanguage('typescript', require('highlight.js/lib/languages/typescript'));
hljs.registerLanguage('json', require('highlight.js/lib/languages/json'));
hljs.registerLanguage('bash', require('highlight.js/lib/languages/bash'));
hljs.registerLanguage('powershell', require('highlight.js/lib/languages/powershell'));
hljs.registerLanguage('python', require('highlight.js/lib/languages/python'));
hljs.registerAliases(['framexml'], { languageName: 'xml' });

const markdown = new MarkdownIt({
    html: false,
    highlight(code, language) {
        const grammar = language.toLowerCase();
        if (!grammar || code.length > 16000 || !hljs.getLanguage(grammar)) return '';
        try { return hljs.highlight(code, { language: grammar, ignoreIllegals: true }).value; }
        catch { return ''; }
    },
});

markdown.validateLink = value => {
    try {
        const url = new URL(value);
        return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
        return false;
    }
};
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    tokens[index].attrSet('target', '_blank');
    tokens[index].attrSet('rel', 'noopener noreferrer');
    return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content);

function renderChatMarkdown(text) {
    return markdown.render(text);
}

module.exports = { renderChatMarkdown };
