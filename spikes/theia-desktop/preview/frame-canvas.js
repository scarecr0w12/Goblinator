const { points } = require('./framexml');
const rgba = color => 'rgba(' + color.map((value, index) => Math.max(0, Math.min(1, value)) * (index < 3 ? 255 : 1)).join(',') + ')';

class FrameCanvas {
    constructor(layer, callbacks) {
        this.layer = layer;
        this.callbacks = callbacks;
        this.nodes = new Map();
        this.selected = undefined;
    }

    show(frames, writable, test, handlers, targets) {
        const scrolling = [...this.nodes].filter(([, widget]) => widget.wrapper.scrollTop || widget.wrapper.scrollLeft)
            .map(([id, widget]) => ({ id, top: widget.wrapper.scrollTop, left: widget.wrapper.scrollLeft }));
        const activeElement = document.activeElement;
        const active = this.layer.contains(activeElement) ? activeElement.dataset.frameId : undefined;
        const selection = active && ((activeElement instanceof HTMLInputElement && activeElement.type === 'text') ||
            activeElement instanceof HTMLTextAreaElement)
            ? [activeElement.selectionStart, activeElement.selectionEnd] : undefined;
        this.drag = undefined;
        this.writable = writable && !test;
        this.test = test;
        this.handlers = handlers;
        this.targets = targets;
        this.nodes.clear();
        this.layer.replaceChildren(...frames.map(frame => this.build(frame)));
        scrolling.forEach(({ id, top, left }) => {
            const wrapper = this.nodes.get(id)?.wrapper;
            if (wrapper) { wrapper.scrollTop = top; wrapper.scrollLeft = left; }
        });
        this.select(this.nodes.has(this.selected) ? this.selected : this.nodes.keys().next().value);
        const next = this.nodes.get(active)?.control;
        next?.focus({ preventScroll: true });
        if (selection && (next?.type === 'text' || next instanceof HTMLTextAreaElement)) next.setSelectionRange(...selection);
        this.layer.dataset.test = String(test);
    }

    build(frame) {
        const wrapper = document.createElement('div');
        wrapper.className = 'studio-design-node';
        const [localX, localY] = points[frame.anchor.point];
        const [targetX, targetY] = points[frame.anchor.relativePoint];
        wrapper.style.left = 'calc(' + targetX + '% + ' + frame.anchor.x + 'px * var(--studio-zoom))';
        wrapper.style.top = 'calc(' + targetY + '% - ' + frame.anchor.y + 'px * var(--studio-zoom))';
        wrapper.style.transform = 'translate(' + -localX + '%, ' + -localY + '%)';

        const testingInput = this.test && frame.type === 'EditBox';
        const checkbox = frame.type === 'CheckButton';
        const testingCheck = this.test && checkbox;
        const runtime = this.test && frame.luaId;
        const multiline = runtime && testingInput && frame.multiline;
        const slider = runtime && frame.type === 'Slider';
        const progress = runtime && frame.type === 'StatusBar';
        const button = !this.test || frame.type === 'Button';
        const control = document.createElement(multiline ? 'textarea' : testingInput || testingCheck || slider ? 'input' : progress ? 'progress' : button ? 'button' : 'div');
        control.className = 'addon-studio-preview-frame';
        if (button) control.type = 'button';
        if (checkbox) control.setAttribute('aria-label', frame.displayName);
        if (testingCheck) {
            control.type = 'checkbox';
            control.classList.add('studio-test-check');
            if (runtime) control.checked = frame.checked;
        }
        if (testingInput) {
            if (!multiline) control.type = 'text';
            control.classList.add('studio-test-input');
            control.setAttribute('aria-label', frame.label || frame.name);
            control.placeholder = 'Type here';
            if (runtime) {
                control.value = frame.label;
                control.maxLength = 400;
                control.addEventListener('input', () => this.callbacks.interact(frame, 'text', control.value));
                control.addEventListener('keydown', event => {
                    if ((!multiline && event.key === 'Enter') || event.key === 'Escape') {
                        event.stopPropagation();
                        this.callbacks.interact(frame, event.key === 'Enter' ? 'enter' : 'escape');
                    }
                });
            }
        }
        if (slider) {
            control.type = 'range';
            control.min = frame.min;
            control.max = frame.max;
            control.step = frame.step;
            control.value = frame.value;
            control.setAttribute('aria-label', frame.name);
            control.addEventListener('change', () => this.callbacks.interact(frame, 'value', Number(control.value)));
        }
        if (progress) {
            control.max = Math.max(frame.max - frame.min, 1);
            control.value = frame.value - frame.min;
            control.setAttribute('aria-label', frame.name);
        }
        if (runtime && 'disabled' in control) control.disabled = frame.disabled && !((button || checkbox) && this.callbacks.inspectButton?.());
        if (runtime) {
            wrapper.classList.add('studio-runtime-node');
            control.classList.add('studio-runtime-control');
            wrapper.style.zIndex = frame.zIndex;
            if (frame.title && button) control.setAttribute('aria-label', frame.title);
            if (frame.alpha !== undefined) wrapper.style.opacity = Math.max(0, Math.min(1, frame.alpha));
            if (frame.color || frame.tint) control.style.backgroundColor = rgba(frame.color || frame.tint);
            if (frame.border) control.style.border = '1px solid ' + rgba(frame.border);
            if (frame.textColor) control.style.color = rgba(frame.textColor);
            if (frame.fontSize) control.style.fontSize = frame.fontSize + 'px';
            if (frame.font) this.callbacks.font?.(frame, control);
            if (testingInput && frame.textColor && !frame.color) {
                control.style.backgroundColor = 'transparent';
                if (!frame.border) control.style.border = 'none';
            }
            if (frame.justify) {
                control.style.textAlign = frame.justify.toLowerCase();
                control.style.justifyItems = frame.justify === 'LEFT' ? 'start' : frame.justify === 'RIGHT' ? 'end' : 'center';
            }
            if (frame.justifyV) {
                control.style.alignItems = frame.justifyV === 'TOP' ? 'start' : frame.justifyV === 'BOTTOM' ? 'end' : 'center';
            }
            if (frame.wordWrap === false) control.style.whiteSpace = 'pre';
            const scrollable = frame.type === 'ScrollFrame' || frame.scrollable;
            if (scrollable || frame.clip) {
                wrapper.classList.add(scrollable ? 'studio-runtime-scroll' : 'studio-runtime-clip');
                wrapper.style.width = 'calc(' + frame.width + 'px * var(--studio-zoom))';
                wrapper.style.height = 'calc(' + frame.height + 'px * var(--studio-zoom))';
            }
            if (frame.texture) this.callbacks.texture(frame, control);
        }
        control.dataset.frameId = frame.id;
        control.dataset.widgetType = frame.type;
        control.dataset.hasChildren = String(frame.children.length > 0);
        const editable = this.writable && frame.anchor.editable;
        control.dataset.editable = String(editable);
        if (!testingInput && !checkbox && !slider && !progress) control.textContent = frame.displayName;
        control.title = editable ? 'Drag or use arrow keys to move ' + frame.name : frame.name;
        wrapper.hidden = this.test && frame.initiallyHidden;
        control.style.width = frame.width + 'px';
        control.style.height = frame.height + 'px';
        control.style.setProperty('--studio-frame-trim', Math.min(19, Math.min(frame.width, frame.height) * 0.20) + 'px');

        this.nodes.set(frame.id, { frame, wrapper, control });
        control.addEventListener('click', () => {
            if (!this.test) this.select(frame.id);
            else if (!runtime) this.play(frame);
            else if (button || checkbox) this.callbacks.interact(frame, 'click');
        });
        control.addEventListener('pointerdown', event => this.begin(event, frame));
        control.addEventListener('pointermove', event => this.follow(event));
        control.addEventListener('pointerup', event => this.finish(event, true));
        control.addEventListener('pointercancel', event => this.finish(event, false));
        control.addEventListener('lostpointercapture', event => this.finish(event, false));
        control.addEventListener('keydown', event => this.nudge(event, frame));
        wrapper.append(control, ...frame.children.map(child => this.build(child)));
        return wrapper;
    }

    select(id) {
        this.nodes.get(this.selected)?.control.setAttribute('aria-pressed', 'false');
        const node = this.nodes.get(id);
        if (!this.test) node?.control.setAttribute('aria-pressed', 'true');
        this.selected = id;
        this.callbacks.select(node?.frame);
    }

    play(frame) {
        const handler = this.handlers.get(frame.id);
        const target = this.targets.get(handler?.target);
        const widget = this.nodes.get(target?.id);
        if (handler?.action === 'clear') {
            if (widget?.frame.type === 'EditBox') widget.control.value = '';
            return;
        }
        if (widget) {
            widget.wrapper.hidden = handler.action === 'toggle'
                ? !widget.wrapper.hidden
                : handler.action === 'hide';
        }
    }

    begin(event, frame) {
        if (this.test || !event.isPrimary || event.button !== 0) {
            return;
        }
        this.select(frame.id);
        const snapshot = this.writable && frame.anchor.editable && this.callbacks.capture();
        if (!snapshot) {
            return;
        }
        const { wrapper, control } = this.nodes.get(frame.id);
        this.drag = {
            frame, wrapper, snapshot, pointer: event.pointerId,
            startX: event.clientX, startY: event.clientY,
            scale: Number(getComputedStyle(control).zoom) || 1,
        };
        control.setPointerCapture(event.pointerId);
    }

    follow(event) {
        const drag = this.drag;
        if (drag?.pointer !== event.pointerId) {
            return;
        }
        drag.wrapper.style.translate = (event.clientX - drag.startX) + 'px ' + (event.clientY - drag.startY) + 'px';
    }

    finish(event, commit) {
        const drag = this.drag;
        if (drag?.pointer !== event.pointerId) {
            return;
        }
        this.drag = undefined;
        drag.wrapper.style.translate = '';
        if (commit) {
            const dx = Math.round((event.clientX - drag.startX) / drag.scale);
            const dy = Math.round((event.clientY - drag.startY) / drag.scale);
            this.callbacks.move(drag.frame, drag.frame.anchor.x + dx, drag.frame.anchor.y - dy, drag.snapshot, true);
        }
    }

    nudge(event, frame) {
        const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
        if (!this.writable || !frame.anchor.editable || !Object.hasOwn(offsets, event.key) || event.altKey || event.ctrlKey || event.metaKey) {
            return;
        }
        const snapshot = this.callbacks.capture();
        if (snapshot) {
            this.select(frame.id);
            event.preventDefault();
            event.stopPropagation();
            const [x, y] = offsets[event.key];
            const step = event.shiftKey ? 10 : 1;
            this.callbacks.move(frame, frame.anchor.x + step * x, frame.anchor.y + step * y, snapshot, false);
        }
    }
}

module.exports = { FrameCanvas };
