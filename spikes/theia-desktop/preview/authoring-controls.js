const { actionTargets, actions, kinds } = require('./authoring');

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function button(text, onClick) {
    const node = element('button', 'studio-author-button', text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

function paletteDrag(control, kind, callbacks) {
    let drag;
    let suppressClick = false;
    control.addEventListener('click', event => {
        if (suppressClick && event.detail > 0) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
        suppressClick = false;
    }, true);
    control.addEventListener('pointerdown', event => {
        if (control.disabled || !event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        const snapshot = callbacks.capturePlacement();
        if (!snapshot) return;
        drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, snapshot };
        control.setPointerCapture(event.pointerId);
    });
    control.addEventListener('pointermove', event => {
        if (drag?.pointer !== event.pointerId) return;
        if (!suppressClick && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
        suppressClick = true;
        callbacks.previewPlacement(kind, event, drag.snapshot);
    });
    const finish = (event, commit) => {
        if (drag?.pointer !== event.pointerId) return;
        const { snapshot } = drag;
        drag = undefined;
        if (suppressClick) callbacks.finishPlacement(kind, commit ? event : undefined, snapshot);
    };
    control.addEventListener('pointerup', event => finish(event, true));
    control.addEventListener('pointercancel', event => finish(event, false));
    control.addEventListener('lostpointercapture', event => finish(event, false));
    control.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !drag) return;
        finish({ pointerId: drag.pointer }, false);
    });
}

class AuthoringControls {
    constructor(callbacks) {
        this.node = element('div', 'studio-author-toolbar');
        const add = element('div', 'studio-author-add');
        add.setAttribute('role', 'group');
        add.setAttribute('aria-label', 'Insert controls');
        this.insert = Object.entries(kinds).map(([id, kind]) => {
            const control = button('+ ' + kind.label, () => callbacks.insert(id));
            control.dataset.insert = id;
            control.setAttribute('aria-label', 'Add ' + kind.label.toLowerCase());
            control.title = 'Click to add or drag onto the canvas';
            paletteDrag(control, id, callbacks);
            add.append(control);
            return control;
        });
        const bar = element('div', 'studio-author-placement');
        const label = element('label', '', 'Insert into');
        this.placement = element('select', 'studio-insert-target');
        this.placement.addEventListener('change', () => callbacks.placement());
        label.append(this.placement);
        const outline = button('Outline', () => callbacks.outline());
        outline.dataset.openOutline = 'true';
        this.snap = element('input');
        this.snap.type = 'checkbox';
        const snapLabel = element('label', 'studio-snap', 'Snap to 8 px');
        snapLabel.prepend(this.snap);
        bar.append(label, snapLabel, outline);
        this.test = button('Test actions', () => callbacks.test());
        this.test.dataset.test = 'toggle';
        this.node.append(add, bar, this.test);

        this.inspector = element('div', 'studio-action-inspector');
        const toolbar = element('div', 'studio-action-header');
        this.code = button('Open code', () => callbacks.code());
        this.code.dataset.openCode = 'true';
        this.heading = element('strong', '', 'On Click');
        toolbar.append(this.heading, this.code);
        this.fields = element('div', 'studio-action-fields');
        const operation = element('label', '', 'Action');
        this.operation = element('select', 'studio-action-operation');
        for (const [id, label] of Object.entries(actions)) this.operation.add(new Option(label, id));
        operation.append(this.operation);
        const target = element('label', '', 'Target');
        this.target = element('select', 'studio-action-target');
        target.append(this.target);
        this.apply = button('Apply action', () => callbacks.apply(this.operation.value, this.target.value));
        this.apply.dataset.applyAction = 'true';
        this.fields.append(operation, target, this.apply);
        this.note = element('p', 'studio-action-note');
        this.inspector.append(toolbar, this.fields, this.note);
    }

    availableParents(options) {
        const current = this.placement.value;
        this.placement.replaceChildren(new Option('Automatic', 'auto'), new Option('Canvas', 'canvas'),
            ...options.map(option => new Option(option.text, option.id)));
        this.placement.value = options.some(option => option.id === current) || current === 'canvas' ? current : 'auto';
    }

    setState(writable, test, hasFrames, hasParent) {
        this.insert.forEach(control => { control.disabled = !writable || test || (kinds[control.dataset.insert].needsParent && !hasParent); });
        this.placement.disabled = !writable || test;
        this.snap.disabled = !writable || test;
        this.test.disabled = !hasFrames;
        this.test.setAttribute('aria-pressed', String(test));
    }

    show(frame, handler, targets, writable, test) {
        this.inspector.hidden = !frame || test;
        if (!frame || test) return;

        const isButton = frame.type === 'Button';
        this.heading.hidden = !isButton;
        this.fields.hidden = !isButton || !!handler?.custom || !writable;
        const updateTargets = selected => {
            const available = actionTargets(this.operation.value, targets);
            this.target.replaceChildren(...[...available].map(([id, frame]) => new Option(frame.displayName, id)));
            this.target.value = available.has(selected) ? selected : this.target.options[0]?.value ?? '';
            this.apply.disabled = !this.target.value;
        };
        this.operation.value = handler?.action ?? 'toggle';
        updateTargets(handler?.target);
        this.operation.onchange = () => updateTargets(this.target.value);
        this.note.textContent = handler?.custom
            ? 'This button uses custom Lua. Open code to edit it.'
            : isButton && targets.size === 0
                ? 'Add or name a frame before connecting an action.'
                : handler?.action
                    ? actions[handler.action] + ' → ' + handler.target
                    : '';
        this.note.hidden = !this.note.textContent;
    }
}

module.exports = { AuthoringControls };
