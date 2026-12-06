const kinds = Object.freeze({
    Frame: { label: 'Frame', width: 166, height: 120, template: 'BasicFrameTemplateWithInset' },
    Button: { label: 'Button', width: 112, height: 28, template: 'UIPanelButtonTemplate' },
    EditBox: { label: 'Input', width: 140, height: 26, template: 'InputBoxTemplate' },
    FontString: { label: 'Text', width: 120, height: 22, needsParent: true },
    CheckButton: { label: 'Checkbox', width: 26, height: 26, template: 'UICheckButtonTemplate' },
});
const actions = Object.freeze({ show: 'Show', hide: 'Hide', toggle: 'Toggle visibility', clear: 'Clear input' });
const globalPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

function children(node, type) {
    return node.children.filter(entry => entry.type === type);
}

function lineIndent(source, position) {
    const lineStart = Math.max(source.lastIndexOf('\n', position - 1), source.lastIndexOf('\r', position - 1)) + 1;
    const before = source.slice(lineStart, position);
    return { start: lineStart, indent: /^[ \t]*$/.test(before) ? before : undefined };
}

function qualified(node, name) {
    const colon = node.tag.indexOf(':');
    return node.tag.slice(0, colon + 1) + name;
}

function newline(source) {
    return source.includes('\r\n') ? '\r\n' : '\n';
}

function appendMarkup(source, node, markup) {
    const eol = newline(source);
    const outer = lineIndent(source, node.start).indent ?? '';
    const childIndent = node.children.map(child => lineIndent(source, child.start).indent)
        .find(indent => indent?.startsWith(outer) && indent.length > outer.length) ?? outer + '    ';
    const content = markup.split('\n').map(line => childIndent + line).join(eol);

    if (node.closeStart === undefined) {
        const at = node.end - 2;
        return { start: at, end: node.end, newText: '>' + eol + content + eol + outer + '</' + node.tag + '>' };
    }
    const close = lineIndent(source, node.closeStart);
    return close.indent === undefined
        ? { start: node.closeStart, end: node.closeStart, newText: eol + content + eol + outer }
        : { start: close.start, end: close.start, newText: content + eol };
}

function namesUnder(node) {
    const names = new Set();
    const walk = current => {
        if (current.attrs.name) names.add(current.attrs.name);
        current.children.forEach(walk);
    };
    walk(node);
    return names;
}

function wrapMarkup(tag, content, attrs = '') {
    return '<' + tag + attrs + '>\n' + content.split('\n').map(line => '    ' + line).join('\n') + '\n</' + tag + '>';
}

function labelMarkup(source, parent, name, width, height, position) {
    const layers = children(parent, 'Layers');
    if (layers.length > 1) return undefined;
    const artwork = layers[0]?.children.find(layer => layer.type === 'Layer' &&
        (!layer.attrs.level || layer.attrs.level === 'ARTWORK'));
    const container = artwork ?? layers[0] ?? parent;
    const q = type => qualified(container, type);
    const offsetY = -46 - ((artwork ? children(artwork, 'FontString').length : 0) % 4) * 24;
    let markup = wrapMarkup(q('FontString'), [
        '<' + q('Size') + ' x="' + width + '" y="' + height + '" />',
        wrapMarkup(q('Anchors'), '<' + q('Anchor') + ' point="TOPLEFT" x="' + (position?.x ?? 12) +
            '" y="' + (position?.y ?? offsetY) + '" />'),
    ].join('\n'), ' name="' + name + '" inherits="GameFontNormal" text="Text"');
    if (!artwork) markup = wrapMarkup(q('Layer'), markup, ' level="ARTWORK"');
    if (!layers.length) markup = wrapMarkup(q('Layers'), markup);
    return { name, edits: [appendMarkup(source, container, markup)] };
}

function addWidget(source, root, kind, parent, stem, position) {
    if (!root || !Object.hasOwn(kinds, kind) || (parent && parent.type !== 'Frame')) {
        return undefined;
    }
    const { label, width, height, template, needsParent } = kinds[kind];
    if (needsParent && !parent) return undefined;
    const existing = namesUnder(root);
    const prefix = 'AS_' + stem.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 48) + label;
    let number = 1;
    while (existing.has(prefix + number)) number++;
    const name = prefix + number;
    if (position && (![position.x, position.y].every(Number.isSafeInteger))) return undefined;
    if (kind === 'FontString') return labelMarkup(source, parent, name, width, height, position);
    const frameLists = parent ? children(parent, 'Frames') : [];
    if (frameLists.length > 1) {
        return undefined;
    }
    const container = frameLists[0] ?? parent ?? root;
    const q = type => qualified(container, type);
    const line = tag => '    ' + tag;
    const extra = kind === 'Button' ? ' text="Button"' : kind === 'EditBox' ? ' autoFocus="false"' : '';
    const offsetX = position?.x ?? (parent ? 12 : -22 - (number - 1) % 4 * 48);
    const offsetY = position?.y ?? (parent ? -24 - (frameLists[0]?.children.length ?? 0) % 4 * 30 : -22 - (number - 1) % 4 * 34);
    const content = [
        '<' + q(kind) + ' name="' + name + '" inherits="' + template + '"' + (!parent ? ' parent="UIParent"' : '') + extra + '>',
        line('<' + q('Size') + ' x="' + width + '" y="' + height + '" />'),
        line('<' + q('Anchors') + '>'),
        line('    <' + q('Anchor') + ' point="' + (parent || position ? 'TOPLEFT' : 'TOPRIGHT') + '" x="' + offsetX + '" y="' + offsetY + '" />'),
        line('</' + q('Anchors') + '>'),
        ...(kind === 'EditBox' ? [line('<' + q('FontString') + ' inherits="GameFontHighlight" />')] : []),
        '</' + q(kind) + '>',
    ].join('\n');
    const markup = parent && frameLists.length === 0
        ? '<' + q('Frames') + '>\n' + content.split('\n').map(line).join('\n') + '\n</' + q('Frames') + '>'
        : content;
    return { name, edits: [appendMarkup(source, container, markup)] };
}

function actionLines(action, target) {
    const calls = { show: 'Show()', hide: 'Hide()', toggle: 'SetShown(not target:IsShown())', clear: 'SetText("")' };
    return ['local target = _G["' + target + '"]', 'if target then', '    target:' + calls[action], 'end'];
}

function readHandler(source, button) {
    const scripts = children(button, 'Scripts');
    const handlers = scripts.flatMap(script => children(script, 'OnClick'));
    const node = handlers[0];
    if (!node) {
        return scripts.length > 1 ? { custom: true } : { scripts: scripts[0] };
    }
    if (scripts.length === 1 && handlers.length === 1 && node.closeStart !== undefined && !Object.keys(node.attrs).length) {
        const fragment = source.slice(node.end, node.closeStart);
        const body = fragment.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/)?.[1];
        const target = body?.match(/^\s*local target = _G\["([A-Za-z_][A-Za-z0-9_]*)"\]/)?.[1];
        if (target) {
            const normalize = input => input.trim().split(/\r?\n/).map(line => line.trim()).join('\n');
            const action = Object.keys(actions).find(id => normalize(body) === normalize(actionLines(id, target).join('\n')));
            if (action) {
                const codeStart = node.end + fragment.indexOf('<![CDATA[') + '<![CDATA['.length + body.search(/\S/);
                return { node, target, action, codeStart };
            }
        }
    }
    return { node, custom: true };
}

function writeAction(source, button, action, target) {
    if (button.type !== 'Button' || (typeof target !== 'string' || !globalPattern.test(target)) || !Object.hasOwn(actions, action)) {
        return [];
    }
    const handler = readHandler(source, button);
    if (handler.custom) {
        return [];
    }
    const anchor = handler.node ?? handler.scripts ?? button;
    const tag = qualified(anchor, 'OnClick');
    const body = '<![CDATA[\n' + actionLines(action, target).map(line => '    ' + line).join('\n') + '\n]]>';
    if (handler.node) {
        const indent = lineIndent(source, anchor.start).indent ?? '';
        return [{
            start: anchor.end, end: anchor.closeStart,
            newText: body.split('\n').join(newline(source) + indent),
        }];
    }

    const content = '<' + tag + '>' + body + '</' + tag + '>';
    return [appendMarkup(source, anchor, handler.scripts
        ? content
        : '<' + qualified(anchor, 'Scripts') + '>\n' + content.split('\n').map(line => '    ' + line).join('\n') +
            '\n</' + qualified(anchor, 'Scripts') + '>')];
}

function namedFrames(frames) {
    const targets = new Map();
    const visit = frame => {
        if (frame.globalName && globalPattern.test(frame.globalName) && frame.type !== 'FontString') {
            targets.set(frame.globalName, targets.has(frame.globalName) ? undefined : frame);
        }
        frame.children.forEach(visit);
    };
    frames.forEach(visit);
    return new Map([...targets].filter(([, frame]) => frame));
}

function actionTargets(action, targets) {
    return action === 'clear' ? new Map([...targets].filter(([, frame]) => frame.type === 'EditBox')) : targets;
}

module.exports = { actionTargets, actions, addWidget, kinds, namedFrames, readHandler, writeAction };
