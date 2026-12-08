const { FrameCanvas } = require('./frame-canvas');
const { button, node } = require('./llm-elements');
const { layoutLuaWidgets } = require('./lua-preview-layout');
const { evidencePanel, showEvidence } = require('./api-evidence');
require('./lua-preview.css');

class LuaPreview {
    constructor(service, slot, sources, onActive, openSource) {
        this.service = service;
        this.slot = slot;
        this.sources = sources;
        this.onActive = onActive;
        this.openSource = openSource;
        this.node = node('div', 'studio-lua-preview');
        this.node.hidden = true;
        const tools = node('div', 'studio-lua-tools');
        this.reset = button(openSource ? 'Rerun preview' : 'Reset simulation', () => this.run());
        this.reset.dataset.luaPreview = 'reset';
        const back = button('Back to design', () => this.stop());
        const scenario = node('select');
        scenario.setAttribute('aria-label', 'Simulated character');
        scenario.add(new Option('Solo character', 'solo'));
        scenario.add(new Option('Guild officer', 'guild'));
        this.scenario = scenario;
        scenario.onchange = () => this.run();
        this.status = node('p', 'studio-lua-status');
        this.status.setAttribute('role', 'status');
        const commands = node('form', 'studio-lua-command');
        const command = node('input');
        command.type = 'text';
        command.maxLength = 200;
        command.placeholder = 'Enter an addon slash command';
        command.setAttribute('aria-label', 'Preview slash command');
        const send = node('button', 'studio-author-button', 'Run');
        send.type = 'submit';
        commands.append(command, send);
        commands.addEventListener('submit', event => {
            event.preventDefault();
            const value = command.value.trim();
            if (value.startsWith('/')) this.interact(undefined, 'command', value);
        });
        this.inspect = button('Find button handler', () => {
            this.setInspect(!this.inspecting);
            if (this.inspecting) this.status.textContent = 'Choose a preview button to open its OnClick handler.';
            else if (this.snapshot) this.receive(this.snapshot);
        });
        this.inspect.hidden = !openSource;
        this.issueLink = button('Open source', () => this.navigate(this.issueLocation));
        this.issueLink.hidden = true;
        tools.append(this.reset, back, scenario, this.inspect, this.status, this.issueLink, commands);

        const canvas = node('div', 'addon-studio-preview-canvas');
        canvas.dataset.mode = 'scene';
        this.canvas = canvas;
        this.zoom = 1;
        const stage = node('div', 'studio-preview-stage');
        this.layer = node('div', 'studio-design-layer');
        stage.append(this.layer);
        canvas.append(stage);
        this.frameCanvas = new FrameCanvas(this.layer, {
            select: () => {},
            inspectButton: () => this.inspecting,
            interact: (frame, kind, value) => {
                if (kind === 'click' && this.inspecting) {
                    const ref = this.snapshot.widgets.find(widget => widget.id === frame.luaId)?.clickSource;
                    this.setInspect(false);
                    const uri = this.locations?.get(ref?.key);
                    if (uri) this.navigate({ uri, line: ref.line, content: this.sourceTexts.get(ref.key) });
                    else this.status.textContent = 'No addon-owned OnClick source was found for ' + frame.name + '.';
                } else this.interact(frame.luaId, kind, value);
            },
            texture: (frame, control) => this.paintTexture(frame, control),
            font: (frame, control) => this.paintFont(frame, control),
        });
        this.output = node('details', 'studio-lua-output');
        this.output.hidden = true;
        this.output.open = true;
        this.log = node('pre');
        this.output.append(node('summary', '', 'Lua output'), this.log);
        this.apiEvidence = evidencePanel('Preview source API references');
        this.node.append(tools, canvas, this.output, this.apiEvidence);
        this.resize = new ResizeObserver(() => this.draw());
        this.resize.observe(this.layer);
    }

    setInspect(value) {
        this.inspecting = value;
        this.canvas.dataset.inspecting = String(value);
        this.inspect.setAttribute('aria-pressed', String(value));
        this.draw();
    }

    async navigate(location) {
        const token = this.token;
        try {
            await this.openSource(location);
        } catch (error) {
            if (this.token === token) this.status.textContent = error.message;
        }
    }

    async run() {
        this.endSession();
        const token = crypto.randomUUID();
        this.token = token;
        this.node.hidden = false;
        this.onActive(true);
        this.reset.focus({ preventScroll: true });
        this.status.textContent = 'Starting Lua simulation…';
        this.inspect.disabled = true;
        this.setInspect(false);
        this.issueLink.hidden = true;
        this.issueLocation = this.context = this.locations = this.sourceTexts = undefined;
        this.output.hidden = true;
        showEvidence(this.apiEvidence);
        this.layer.replaceChildren();
        this.queue = { count: 0, last: Promise.resolve() };
        try {
            const { resolveTexture, resolveFont, locations, context, ...source } = await this.sources();
            if (this.token !== token) return;
            this.resolveTexture = resolveTexture;
            this.resolveFont = resolveFont;
            this.locations = locations;
            this.context = context;
            this.sourceTexts = new Map(source.files.map(file => [(file.addon ?? source.addon) + '/' + file.path, file.content]));
            this.textures = new Map();
            this.fonts = new Map();
            const snapshot = await this.service.start(this.slot, token, { ...source, scenario: this.scenario.value });
            if (this.token === token) this.receive(snapshot);
        } catch (error) {
            if (this.token !== token) return;
            this.status.textContent = error.message || 'The simulation could not start.';
            this.showIssueLocation(error.location);
        }
    }

    showIssueLocation(location) {
        this.issueLocation = location;
        this.issueLink.hidden = !location || !this.openSource;
        if (location) this.issueLink.textContent = 'Open ' + location.uri.path.base + ':' + location.line;
    }

    interact(id, kind, value) {
        const { token, queue } = this;
        if (!token || !this.snapshot || queue.count >= 32) return;
        queue.count++;
        queue.last = queue.last.then(async () => {
            if (this.token !== token) return;
            try {
                const next = await this.service.interact(this.slot, token, { id, kind, value });
                if (this.token === token && queue.count === 1) this.receive(next);
            } catch (error) {
                if (this.token !== token) return;
                this.endSession();
                this.status.textContent = error.message || 'The simulation stopped. Reset to try again.';
            }
        }).finally(() => queue.count--);
    }

    receive(snapshot) {
        this.snapshot = snapshot;
        if (snapshot.apiEvidence) showEvidence(this.apiEvidence, snapshot.apiEvidence);
        const widgets = snapshot.widgets.length;
        this.inspect.disabled = !snapshot.widgets.some(widget => ['Button', 'CheckButton'].includes(widget.kind));
        this.status.textContent = widgets ? 'Lua simulation · ' + widgets + (widgets === 1 ? ' widget' : ' widgets')
            : 'No widgets were created. Check the Lua output for details.';
        if (snapshot.loadError) {
            this.status.textContent = 'First simulation startup error · ' + snapshot.loadError;
            const match = /^(.+?):(\d+):/.exec(snapshot.loadError);
            const uri = this.locations?.get(match?.[1]);
            this.showIssueLocation(uri && { uri, line: Number(match[2]), content: this.sourceTexts.get(match[1]) });
        }
        if (this.context) this.status.textContent = this.context + ' · ' + this.status.textContent;
        this.log.textContent = snapshot.messages.join('\n');
        this.output.hidden = !snapshot.messages.length;
        this.draw();
    }

    draw() {
        if (this.node.hidden || !this.snapshot || !this.layer.clientWidth || !this.layer.clientHeight) return;
        const roots = this.snapshot.widgets.filter(widget => widget.parent === 1 && widget.shown && widget.kind === 'Frame');
        const width = Math.max(1, ...roots.map(widget => widget.width ?? 0));
        const height = Math.max(1, ...roots.map(widget => widget.height ?? 0));
        const fit = Math.min(1, (this.layer.clientWidth - 16) / width, (this.layer.clientHeight - 16) / height);
        const zoom = Math.max(.2, fit * this.zoom);
        this.canvas.style.setProperty('--studio-zoom', zoom);
        const frames = layoutLuaWidgets(this.snapshot.widgets, this.layer.clientWidth / zoom, this.layer.clientHeight / zoom);
        this.frameCanvas.show(frames, false, true, new Map(), new Map());
    }

    paintTexture(frame, control) {
        if (!this.resolveTexture || !frame.texture) return;
        const tint = frame.tint?.map(value => Math.max(0, Math.min(1, value)));
        const key = frame.texture + (tint ? ':' + tint.join(',') : '');
        if (!this.textures.has(key)) {
            if (this.textures.size >= 140) return;
            this.textures.set(key, this.resolveTexture(frame.texture, tint));
        }
        this.textures.get(key).then(url => {
            if (!url || !control.isConnected) return;
            control.style.backgroundImage = 'url(' + url + ')';
            control.style.backgroundColor = 'transparent';
            control.style.backgroundSize = frame.tile ? 'auto' : '100% 100%';
            control.style.backgroundRepeat = frame.tile ? 'repeat' : 'no-repeat';
            if (frame.coords && !frame.tile) {
                const [left, right, top, bottom] = frame.coords;
                const w = right - left, h = bottom - top;
                if (w > 0 && h > 0) {
                    control.style.backgroundSize = (100 / w) + '% ' + (100 / h) + '%';
                    control.style.backgroundPosition = (w === 1 ? 0 : 100 * left / (1 - w)) + '% ' +
                        (h === 1 ? 0 : 100 * top / (1 - h)) + '%';
                }
            }
        });
    }

    paintFont(frame, control) {
        if (!this.resolveFont) return;
        if (!this.fonts.has(frame.font)) {
            if (this.fonts.size >= 16) return;
            const token = this.token;
            const family = 'StudioPreviewFont-' + token + '-' + this.fonts.size;
            this.fonts.set(frame.font, this.resolveFont(frame.font).then(async bytes => {
                if (!bytes || this.token !== token) return;
                const font = await new FontFace(family, bytes).load();
                if (this.token !== token) return;
                document.fonts.add(font);
                this.loadedFonts.add(font);
                return family;
            }).catch(() => undefined));
        }
        this.fonts.get(frame.font).then(family => {
            if (family && control.isConnected) control.style.fontFamily = family;
        });
    }

    setZoom(value) {
        this.zoom = Number(value);
        this.canvas.style.setProperty('--studio-zoom', value);
        this.draw();
    }

    setMode(mode) {
        this.canvas.dataset.mode = mode;
    }

    endSession() {
        for (const font of this.loadedFonts ?? []) document.fonts.delete(font);
        this.loadedFonts = new Set();
        const token = this.token;
        this.token = this.snapshot = undefined;
        if (token) this.service.stop(this.slot, token).catch(() => {});
    }

    stop() {
        this.endSession();
        if (!this.node.hidden) {
            this.node.hidden = true;
            this.onActive(false);
        }
    }

    dispose() {
        this.endSession();
        this.resize.disconnect();
    }
}

module.exports = { LuaPreview };
