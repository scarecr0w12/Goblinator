const { SaxesParser } = require('saxes');

const points = Object.freeze({
    TOPLEFT: [0, 0], TOP: [50, 0], TOPRIGHT: [100, 0],
    LEFT: [0, 50], CENTER: [50, 50], RIGHT: [100, 50],
    BOTTOMLEFT: [0, 100], BOTTOM: [50, 100], BOTTOMRIGHT: [100, 100],
});
const widgetTypes = new Set(['Frame', 'Button', 'CheckButton', 'EditBox', 'ScrollFrame', 'Slider', 'StatusBar', 'FontString']);

function parse(source) {
    const parser = new SaxesParser({ xmlns: true, additionalNamespaces: { xsi: 'http://www.w3.org/2001/XMLSchema-instance' } });
    const open = [];
    let root;
    parser.on('doctype', () => { throw new Error('FrameXML does not support document types.'); });
    parser.on('opentag', tag => {
        const start = source.lastIndexOf('<', parser.position - 1);
        const node = {
            type: tag.local,
            tag: tag.name,
            namespace: tag.uri,
            attrs: Object.fromEntries(Object.values(tag.attributes).map(attr => [attr.name, attr.value])),
            children: [],
            start,
            line: parser.line - (source.slice(start, parser.position).match(/\r\n|\r|\n/g)?.length ?? 0),
            end: parser.position,
        };
        if (open.length) {
            open.at(-1).children.push(node);
        } else {
            root = node;
        }
        open.push(node);
    });
    parser.on('closetag', tag => {
        const node = open.pop();
        node.closeEnd = parser.position;
        if (!tag.isSelfClosing) {
            node.closeStart = source.lastIndexOf('</', parser.position - 1);
        }
    });
    parser.write(source).close();
    return root;
}

function child(node, type) {
    return node?.children.find(entry => entry.type === type);
}

function dimensions(node) {
    if (!node || child(node, 'RelDimension')) {
        return undefined;
    }
    const box = child(node, 'AbsDimension') ?? node;
    const { x, y } = box.attrs;
    const width = Number(x);
    const height = Number(y);
    if (width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)) {
        return { width, height };
    }
}

function designerAnchor(node, nested) {
    const entries = child(node, 'Anchors')?.children ?? [];
    const anchor = entries.find(entry => entry.type === 'Anchor');
    if (!anchor) {
        return { point: 'CENTER', relativePoint: 'CENTER', x: 0, y: 0, editable: false };
    }

    const { point, relativePoint = point, relativeTo, relativeKey } = anchor.attrs;
    const supportedPoint = Object.hasOwn(points, point) && Object.hasOwn(points, relativePoint);
    const offset = child(anchor, 'Offset');
    const values = child(offset, 'AbsDimension') ?? offset ?? anchor;
    const x = Number(values.attrs.x ?? 0);
    const y = Number(values.attrs.y ?? 0);
    const numeric = Number.isFinite(x) && Number.isFinite(y);
    const localReference = nested
        ? !relativeTo || relativeTo === '$parent'
        : !relativeTo || relativeTo === 'UIParent';
    const localParent = nested
        ? !node.attrs.parent || node.attrs.parent === '$parent'
        : !node.attrs.parent || node.attrs.parent === 'UIParent';
    const editable = entries.length === 1 && supportedPoint && numeric && localReference && localParent &&
        !relativeKey && !child(offset, 'RelDimension') &&
        !(offset && (anchor.attrs.x !== undefined || anchor.attrs.y !== undefined));
    return {
        point: supportedPoint ? point : 'CENTER',
        relativePoint: supportedPoint ? relativePoint : 'CENTER',
        x: numeric ? x : 0,
        y: numeric ? y : 0,
        editable,
        values,
    };
}

function readWidgets(nodes, parentId = '', omitted = { count: 0 }) {
    return nodes.flatMap((node, index) => {
        if (!widgetTypes.has(node.type) || node.attrs.virtual === 'true' || node.attrs.virtual === '1') {
            return [];
        }
        const size = dimensions(child(node, 'Size'));
        if (!size) {
            omitted.count++;
            return [];
        }

        const id = parentId + '/' + index;
        const name = node.attrs.name || node.attrs.parentKey || node.type;
        const generated = name.startsWith('AS_') ? /(Frame|Button|Input|Checkbox)(\d+)$/.exec(name) : undefined;
        return [{
            id,
            node,
            type: node.type,
            globalName: node.attrs.name,
            label: node.attrs.text,
            initiallyHidden: node.attrs.hidden === 'true' || node.attrs.hidden === '1',
            name,
            displayName: node.attrs.text || (generated ? generated[1] + ' ' + generated[2] : name),
            parentName: node.attrs.parent,
            anchor: designerAnchor(node, !!parentId),
            ...size,
            children: readWidgets([
                ...(child(node, 'Frames')?.children ?? []),
                ...(child(node, 'Layers')?.children ?? []).flatMap(layer => layer.children.filter(entry => entry.type === 'FontString')),
            ], id, omitted),
        }];
    });
}

function readFrameXml(source) {
    let root;
    try {
        root = parse(source);
    } catch {
        return { message: 'The XML is incomplete or invalid.' };
    }
    if (root?.type !== 'Ui') {
        return { message: 'The document needs a Ui root element.' };
    }
    const omitted = { count: 0 };
    const frames = readWidgets(root.children, '', omitted);
    return frames.length
        ? { root, frames, omitted: omitted.count }
        : { root, frames, message: 'Add a frame, button or input to start designing.' };
}

// Replace only the numeric attribute values or add missing offsets at the end of their opening tag.
function moveAnchor(source, anchor, x, y) {
    if (!anchor.editable || !Number.isFinite(x) || !Number.isFinite(y)) {
        return [];
    }
    const { start, end } = anchor.values;
    const tag = source.slice(start, end);
    const attrs = new Map();
    for (const match of tag.matchAll(/\s+([^\s=]+)\s*=\s*(["'])([\s\S]*?)\2/g)) {
        const content = start + match.index + match[0].indexOf(match[2]) + 1;
        attrs.set(match[1], { start: content, end: content + match[3].length });
    }

    const inserts = [];
    const edits = [];
    for (const [axis, value] of Object.entries({ x, y })) {
        if (value === anchor[axis]) {
            continue;
        }
        const newText = String(value);
        const range = attrs.get(axis);
        if (range) {
            edits.push({ ...range, newText });
        } else {
            inserts.push(' ' + axis + '="' + newText + '"');
        }
    }
    if (inserts.length) {
        const close = tag.match(/\s*\/?>$/);
        if (!close) {
            return [];
        }
        const at = start + close.index;
        edits.push({ start: at, end: at, newText: inserts.join('') });
    }
    return edits;
}

module.exports = { readFrameXml, moveAnchor, points };
