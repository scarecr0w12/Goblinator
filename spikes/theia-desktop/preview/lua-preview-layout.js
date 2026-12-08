const { points } = require('./framexml');

const gridPoint = name => points[name] ?? points.CENTER;
const plain = value => value.replace(/\|c[\da-f]{8}|\|r/gi, '').replace(/\|n/g, '\n');
const strata = { WORLD: 0, BACKGROUND: 1, LOW: 2, MEDIUM: 3, HIGH: 4, DIALOG: 5, FULLSCREEN: 6, FULLSCREEN_DIALOG: 7, TOOLTIP: 8 };
const layers = { BACKGROUND: -4, BORDER: -3, ARTWORK: -2, OVERLAY: 2 };

function layoutLuaWidgets(widgets, width, height) {
    const entries = new Map(widgets.map(widget => [widget.id, widget]));
    const root = { x: 0, y: 0, width, height };
    const bounds = new Map([[1, root]]);
    const visiting = new Set();

    function resolve(id) {
        if (bounds.has(id)) return bounds.get(id);
        if (visiting.has(id) || !entries.has(id)) return root;
        visiting.add(id);
        const widget = entries.get(id);
        const parent = resolve(widget.parent);
        const anchors = Object.values(widget.anchor ?? {}).sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
        const first = widget.anchor?.[widget.first] ?? { point: 'CENTER', relativePoint: 'CENTER', x: 0, y: 0, target: widget.parent };
        const locate = anchor => {
            const relative = resolve(anchor.target);
            const [x, y] = gridPoint(anchor.relativePoint);
            return [relative.x + relative.width * x / 100 + anchor.x, relative.y + relative.height * y / 100 - anchor.y];
        };
        const [x, y] = locate(first);
        const [horizontal, vertical] = gridPoint(first.point).map(value => value / 100);
        const size = (axis, explicit, defaultSize) => {
            if (explicit > 0) return explicit;
            const firstPoint = axis ? vertical : horizontal;
            const distance = anchor => Math.abs(gridPoint(anchor.point)[axis] / 100 - firstPoint);
            const other = anchors.find(anchor => distance(anchor) === 1) ??
                (!(widget.kind === 'FontString' && axis === 1) && anchors.find(anchor => distance(anchor) === .5));
            if (other) {
                const end = locate(other)[axis];
                const difference = gridPoint(other.point)[axis] / 100 - firstPoint;
                return Math.min(3000, Math.max(1, (end - (axis ? y : x)) / difference));
            }
            return defaultSize;
        };
        const defaultWidth = widget.kind === 'FontString' ? Math.max(16, Math.min(500, widget.text.length * 8 + 16))
            : widget.kind === 'Frame' ? 160 : widget.kind === 'CheckButton' ? 24 : widget.kind === 'Texture' ? parent.width : 100;
        const lineHeight = (widget.fontSize || 12) * 1.25;
        const w = size(0, widget.width, defaultWidth);
        const lineLength = Math.max(1, Math.floor(w / ((widget.fontSize || 12) * .58)));
        const lines = widget.wordWrap && widget.kind === 'FontString' ? plain(widget.text).split('\n')
            .reduce((count, line) => count + Math.max(1, Math.ceil(line.length / lineLength)), 0) : 1;
        const defaultHeight = widget.kind === 'FontString' ? lines * lineHeight : widget.kind === 'Frame' ? 100
            : widget.kind === 'Texture' ? parent.height : widget.kind === 'EditBox' && widget.multiline ? Math.max(26, parent.height - 10) : 26;
        const h = size(1, widget.height, defaultHeight);
        const box = { x: x - w * horizontal, y: y - h * vertical, width: w, height: h };
        visiting.delete(id);
        bounds.set(id, box);
        return box;
    }

    const children = new Map();
    for (const widget of widgets) {
        const parent = entries.has(widget.parent) ? widget.parent : 1;
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(widget);
    }
    function descend(parent) {
        const parentBox = resolve(parent);
        return (children.get(parent) ?? []).filter(widget => widget.shown && (widget.kind !== 'Frame' ||
            widget.width || widget.height || widget.first || widget.text || children.has(widget.id)))
            .filter(widget => widget.layer !== 'HIGHLIGHT')
            .sort((a, b) => (a.drawOrder ?? a.id) - (b.drawOrder ?? b.id))
            .map(widget => {
            const box = resolve(widget.id);
            const name = widget.name || widget.kind;
            const hasTitle = children.get(widget.id)?.some(child => child.title && child.text);
            const caption = widget.kind === 'Button' && children.get(widget.id)?.find(child =>
                child.kind === 'FontString' && child.shown && child.text)?.text;
            // A transparent hit target over a client-only icon still needs a visible label in the simulator.
            const iconLabel = widget.kind === 'Button' && widget.clickSource && widget.name && !widget.text && !caption &&
                parent !== 1 && parentBox.width <= 96 && parentBox.height <= 96 &&
                children.get(parent)?.some(peer => peer.shown && peer.textureId) &&
                widget.name.split(/[.$_]+/).filter(Boolean).at(-1);
            return {
                id: 'lua-' + widget.id, luaId: widget.id, name, type: widget.kind,
                displayName: hasTitle ? '' : plain(widget.text) || iconLabel || '', title: caption && plain(caption),
                label: widget.text, disabled: !widget.enabled, checked: widget.checked, value: widget.value,
                min: widget.min, max: widget.max, step: widget.step, color: widget.color,
                tint: widget.tint, border: widget.border, textColor: widget.textColor, fontSize: widget.fontSize, font: widget.font,
                justify: widget.justify, justifyV: widget.justifyV, wordWrap: widget.wordWrap,
                alpha: widget.alpha, texture: widget.texture, tile: widget.tile,
                coords: widget.coords, multiline: widget.multiline, clip: widget.clip, scrollable: widget.scrollable,
                zIndex: parent === 1 ? (strata[widget.strata ?? 'MEDIUM'] ?? 3) * 10001 + (widget.level ?? 0)
                    : (widget.level ?? 0) * 5 + (layers[widget.layer] ?? 0),
                initiallyHidden: !widget.shown, width: box.width, height: box.height,
                anchor: { point: 'TOPLEFT', relativePoint: 'TOPLEFT', x: box.x - parentBox.x, y: parentBox.y - box.y },
                children: descend(widget.id),
            };
        });
    }
    return descend(1);
}

module.exports = { layoutLuaWidgets };
