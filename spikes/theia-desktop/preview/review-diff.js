const { structuredPatch } = require('diff');
const { node } = require('./llm-elements');

function renderDiff(code, file) {
    const patch = structuredPatch(file.name, file.name, file.original, file.content, '', '', { context: 3, timeout: 350 });
    const hunk = text => node('span', 'studio-diff-line studio-diff-hunk', text + '\n');
    const line = text => {
        const type = { '+': 'added', '-': 'removed', '\\': 'hunk' }[text[0]];
        return node('span', 'studio-diff-line' + (type ? ' studio-diff-' + type : ''), text + '\n');
    };
    if (patch) {
        code.replaceChildren(...patch.hunks.flatMap(part => [
            hunk('@@ -' + part.oldStart + ',' + part.oldLines + ' +' + part.newStart + ',' + part.newLines + ' @@'),
            ...part.lines.map(line),
        ]));
        return;
    }
    const full = document.createDocumentFragment();
    full.append(hunk('Full comparison · original'));
    for (const text of file.original.split('\n')) full.append(line('-' + text));
    full.append(hunk('Full comparison · proposed'));
    for (const text of file.content.split('\n')) full.append(line('+' + text));
    code.replaceChildren(full);
}

module.exports = { renderDiff };
