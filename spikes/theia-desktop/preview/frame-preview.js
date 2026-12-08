const { DisposableCollection } = require('@theia/core/lib/common/disposable');
const { BaseWidget } = require('@theia/core/lib/browser/widgets/widget');
const { MonacoEditor } = require('@theia/monaco/lib/browser/monaco-editor');
const { FrameCanvas } = require('./frame-canvas');
const { AddonProjectPanel } = require('./addon-project-panel');
const { readFrameXml, moveAnchor } = require('./framexml');
const { actionTargets, addWidget, kinds, namedFrames, readHandler, writeAction } = require('./authoring');
const { AuthoringControls } = require('./authoring-controls');
const { WidgetOutline } = require('./widget-outline');
const { LuaPreview } = require('./lua-preview');
require('./preview.css');

const previewId = 'addon-studio.framexml-preview';

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text) {
        node.textContent = text;
    }
    return node;
}

class FrameXmlPreview extends BaseWidget {
    constructor(editors, fileService, workspace, openLlm, runtime, sources, openSnippets) {
        super();
        this.id = previewId;
        this.title.label = 'FrameXML Preview';
        this.title.caption = 'FrameXML Preview';
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-preview addon-studio-preview-tab-icon';
        this.node.classList.add('addon-studio-preview');
        this.editors = editors;
        this.editorListeners = new DisposableCollection();

        const header = element('header', 'studio-preview-header');
        const identity = element('div', 'studio-preview-identity');
        const wordmark = element('div', 'studio-preview-wordmark');
        this.filename = element('p', 'studio-preview-filename');
        wordmark.append(element('h2', '', 'Live View'), this.filename);
        identity.append(element('span', 'studio-preview-mark'), wordmark);
        header.append(identity);

        this.canvas = element('div', 'addon-studio-preview-canvas');
        const stage = element('div', 'studio-preview-stage');
        this.layer = element('div', 'studio-design-layer');
        this.empty = element('p', 'studio-preview-message');
        this.empty.setAttribute('role', 'status');
        this.placementGhost = element('div', 'studio-placement-ghost');
        this.placementGhost.hidden = true;
        this.placementGhost.setAttribute('aria-hidden', 'true');
        this.design = new FrameCanvas(this.layer, {
            select: frame => this.showFrame(frame),
            capture: () => this.captureEditor(),
            move: (frame, x, y, snapshot, focusEditor) => this.moveFrame(frame, x, y, snapshot, focusEditor),
        });
        stage.append(this.layer, this.empty, this.placementGhost);
        this.canvas.append(stage);

        const toolbar = element('div', 'studio-preview-toolbar');
        const modes = element('div', 'studio-preview-modes');
        modes.setAttribute('role', 'group');
        modes.setAttribute('aria-label', 'Canvas backdrop');
        const modeButtons = ['Scene', 'Grid'].map(mode => {
            const button = element('button', '', mode);
            button.type = 'button';
            button.dataset.mode = mode.toLowerCase();
            button.addEventListener('click', () => setMode(button.dataset.mode));
            modes.append(button);
            return button;
        });

        const setMode = mode => {
            this.canvas.dataset.mode = mode;
            this.lua?.setMode(mode);
            for (const button of modeButtons) {
                button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
            }
        };
        setMode('scene');

        const zoom = element('select', 'studio-preview-zoom');
        zoom.setAttribute('aria-label', 'Preview zoom');
        for (const percentage of [50, 75, 100, 125, 150, 200]) {
            const option = element('option', '', percentage + '%');
            option.value = String(percentage / 100);
            zoom.append(option);
        }
        zoom.value = '1';
        zoom.addEventListener('change', () => {
            this.canvas.style.setProperty('--studio-zoom', zoom.value);
            this.lua.setZoom(zoom.value);
        });
        const llm = element('button', 'studio-author-button', 'LLM Assistant');
        llm.type = 'button';
        llm.dataset.llm = 'open';
        llm.onclick = openLlm;
        this.runLua = element('button', 'studio-author-button', 'Run Lua preview');
        this.runLua.type = 'button';
        this.runLua.dataset.luaPreview = 'live';
        this.runLua.onclick = () => this.lua.run();
        const snippets = element('button', 'studio-author-button', 'Snippets');
        snippets.type = 'button';
        snippets.onclick = openSnippets;
        toolbar.append(modes, zoom, this.runLua, snippets, llm);

        this.status = element('div', 'addon-studio-preview-status');
        this.status.setAttribute('role', 'status');
        this.status.setAttribute('aria-atomic', 'true');
        this.framePicker = element('select', 'studio-frame-picker');
        this.framePicker.setAttribute('aria-label', 'Preview frame');
        this.framePicker.addEventListener('change', () => this.design.select(this.framePicker.value));
        this.note = element('p', 'studio-designer-note');
        const properties = element('dl', 'studio-preview-properties');
        this.properties = new Map();
        for (const label of ['Size', 'Anchor', 'Offset', 'Parent']) {
            const group = element('div', 'studio-preview-property');
            const value = element('dd', '');
            group.append(element('dt', '', label), value);
            this.properties.set(label, value);
            properties.append(group);
        }
        this.outline = new WidgetOutline(id => this.design.select(id), () => {
            const parent = this.parentOf(this.selectedFrame);
            if (parent) this.design.select(parent.id);
        });
        this.authoring = new AuthoringControls({
            placement: () => this.updateInsertState(),
            outline: () => {
                this.outline.node.open = !this.outline.node.open;
                if (this.outline.node.open) this.outline.node.querySelector('summary').focus();
            },
            insert: kind => this.insertWidget(kind),
            capturePlacement: () => this.captureEditor(),
            previewPlacement: (kind, event, snapshot) => this.previewPlacement(kind, event, snapshot),
            finishPlacement: (kind, event, snapshot) => this.finishPlacement(kind, event, snapshot),
            test: () => {
                this.testing = !this.testing;
                this.render();
            },
            apply: (action, target) => this.applyAction(action, target),
            code: () => this.openCode(),
        });
        this.status.append(this.framePicker, properties, this.note, this.outline.node, this.authoring.inspector);
        this.project = new AddonProjectPanel(fileService, workspace, sources.models);
        this.lua = new LuaPreview(runtime, 'live', () => sources.live(this.editor, this.targetId, this.entryUri), active => {
            if (active) this.entryUri ??= this.editor?.uri;
            else this.entryUri = undefined;
            this.refreshProject();
            this.runLua.hidden = active;
            this.authoring.node.hidden = active;
            this.render();
        }, location => this.openRuntimeSource(location));
        this.project.selector.addEventListener('change', () => this.lua.stop());
        this.toDispose.push(this.lua);
        this.node.append(header, this.project.node, this.authoring.node, toolbar, this.canvas, this.lua.node, this.status);
        this.toDispose.push(this.project);

        this.toDispose.push(this.editorListeners);
        this.toDispose.push(editors.onCurrentEditorChanged(editor => {
            if (editor) {
                this.watch(editor);
            }
        }));
        this.watch(editors.currentEditor);
    }

    watch(editor) {
        this.editorListeners.dispose();
        if (editor?.editor !== this.editor && !(this.openingSource && editor?.editor.uri.isEqual(this.openingSource))) {
            this.lua.stop();
            this.testing = false;
            this.design.selected = undefined;
            this.authoring.placement.value = 'auto';
        }
        this.editor = editor?.editor;
        if (this.editor) {
            this.editorListeners.push(this.editor.onDocumentContentChanged(() => {
                if (this.editor.uri.path.ext.toLowerCase() === '.toc') {
                    this.refreshProject();
                }
                this.render();
                if (!this.lua.node.hidden) this.lua.status.textContent = 'Source changed. Rerun preview to use the current editor buffers.';
            }));
            this.editorListeners.push(editor.onDispose(() => {
                if (this.editor === editor.editor) {
                    this.watch(this.editors.currentEditor === editor ? undefined : this.editors.currentEditor);
                }
            }));
        }
        this.refreshProject();
        this.render();
    }

    refreshProject() {
        this.project.refresh(this.entryUri ? { uri: this.entryUri } : this.editor);
    }

    render() {
        this.placementGhost.hidden = true;
        const file = this.editor?.uri.path.base;
        this.filename.textContent = file || 'No file selected';
        this.runLua.disabled = !file || !/\.(lua|xml|toc)$/i.test(file);
        this.canvas.hidden = !this.lua.node.hidden;
        const source = file?.toLowerCase().endsWith('.xml') ? this.editor.document.getText() : undefined;
        const model = source === undefined
            ? { message: /\.lua$/i.test(file ?? '') ? 'Run Lua preview to see the interface created by this source.' : 'Open a Lua or FrameXML file to preview it.' }
            : readFrameXml(source);
        this.model = model;
        this.targets = namedFrames(model.frames ?? []);
        this.handlers = new Map();
        this.parentOptions = [];
        this.layer.hidden = !model.root;
        this.status.hidden = !!model.message || !this.lua.node.hidden;
        this.empty.hidden = !model.message;
        this.empty.textContent = model.message || '';
        this.framePicker.replaceChildren();
        this.omitted = model.omitted;
        this.addFrameOptions(source, model.frames ?? []);
        this.authoring.availableParents(this.parentOptions);
        this.outline.render(model.frames ?? []);
        this.design.show(model.frames ?? [], !!this.captureEditor(), this.testing, this.handlers, this.targets);
        if (this.pendingName) {
            const created = [...this.design.nodes.values()].find(entry => entry.frame.globalName === this.pendingName)?.frame;
            this.pendingName = undefined;
            if (created) this.design.select(created.id);
        }
    }

    addFrameOptions(source, frames, depth = 0) {
        for (const frame of frames) {
            const option = element('option', '', '\u00a0\u00a0'.repeat(depth) + frame.name);
            option.value = frame.id;
            if (frame.type === 'Button') this.handlers.set(frame.id, readHandler(source, frame.node));
            this.framePicker.append(option);
            if (frame.type === 'Frame') this.parentOptions.push({ id: frame.id, text: option.text });
            this.addFrameOptions(source, frame.children, depth + 1);
        }
    }

    showFrame(frame) {
        this.selectedFrame = frame;
        this.outline.highlight(frame, !!this.parentOf(frame));
        this.updateInsertState();
        this.authoring.show(frame, this.handlers.get(frame?.id), this.targets, !!this.captureEditor(), this.testing);
        if (!frame) {
            return;
        }
        this.framePicker.value = frame.id;
        this.properties.get('Size').textContent = frame.width + ' × ' + frame.height;
        this.properties.get('Anchor').textContent = frame.anchor.point;
        this.properties.get('Offset').textContent = frame.anchor.x + ', ' + frame.anchor.y;
        this.properties.get('Parent').textContent = frame.parentName || (frame.id.split('/').length > 2 ? 'Enclosing frame' : 'UIParent');
        this.note.textContent = frame.anchor.editable
            ? 'Drag to move. Arrow keys nudge the selected frame.'
            : 'Visual movement needs one literal anchor to the canvas or parent frame.';
        if (frame.anchor.editable && !this.captureEditor()) {
            this.note.textContent = 'This editor is read-only.';
        }
        if (this.omitted) {
            this.note.textContent += ' Frames without a literal size are hidden.';
        }
    }

    captureEditor() {
        const editor = this.editor;
        if (!(editor instanceof MonacoEditor) || editor.isReadonly || !editor.getControl().getModel()) {
            return undefined;
        }
        return { editor, version: editor.document.version };
    }

    parentOf(frame) {
        return frame && this.design.nodes.get(frame.id.slice(0, frame.id.lastIndexOf('/')))?.frame;
    }

    insertionParent(kind) {
        const placement = this.authoring.placement.value;
        if (placement === 'canvas') return undefined;
        if (placement !== 'auto') return this.design.nodes.get(placement)?.frame;
        if (kind === 'Frame') return undefined;
        let frame = this.selectedFrame;
        while (frame && frame.type !== 'Frame') frame = this.parentOf(frame);
        return frame ?? (kind === 'FontString' ? this.design.nodes.get(this.parentOptions[0]?.id)?.frame : undefined);
    }

    updateInsertState() {
        this.authoring.setState(!!this.model.root && !!this.captureEditor(), this.testing,
            !!this.model.frames?.length, !!this.insertionParent('FontString'));
    }

    selectedSource() {
        const frame = this.selectedFrame;
        return frame && this.editor.document.getText().slice(frame.node.start, frame.node.closeEnd);
    }

    selectTarget(targetId) {
        if (targetId !== this.targetId) this.lua.stop();
        return this.project.selectTarget(targetId);
    }

    get targetId() {
        return this.project.selector.value;
    }

    placementPoint(kind, event, snapshot) {
        if (this.testing || this.canvas.hidden || !this.model.root || snapshot.editor !== this.editor ||
            snapshot.version !== this.editor.document.version) return;
        const { clientX, clientY } = event;
        const inRect = rect => clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
        if (!inRect(this.canvas.getBoundingClientRect()) || !inRect(this.layer.getBoundingClientRect())) return;
        const selected = this.authoring.placement.value;
        const underPointer = document.elementsFromPoint(clientX, clientY)
            .find(node => node.dataset?.frameId && this.layer.contains(node));
        let parent = selected === 'auto' ? this.design.nodes.get(underPointer?.dataset.frameId)?.frame
            : this.design.nodes.get(selected)?.frame;
        while (parent && parent.type !== 'Frame') parent = this.parentOf(parent);
        if (kinds[kind].needsParent && !parent) return;
        const bounds = (this.design.nodes.get(parent?.id)?.control ?? this.layer).getBoundingClientRect();
        if (!inRect(bounds)) return;
        const scale = Number(getComputedStyle(this.canvas).getPropertyValue('--studio-zoom')) || 1;
        const step = this.authoring.snap.checked ? 8 : 1;
        const round = value => Math.round(value / scale / step) * step;
        return { parent, bounds, scale, x: round(clientX - bounds.left), y: -round(clientY - bounds.top) };
    }

    previewPlacement(kind, event, snapshot) {
        const position = this.placementPoint(kind, event, snapshot);
        this.placementGhost.hidden = !position;
        if (!position) return;
        const { bounds, scale, x, y } = position;
        const stage = this.placementGhost.parentElement.getBoundingClientRect();
        Object.assign(this.placementGhost.style, {
            left: bounds.left - stage.left + x * scale + 'px',
            top: bounds.top - stage.top - y * scale + 'px',
            width: kinds[kind].width * scale + 'px',
            height: kinds[kind].height * scale + 'px',
        });
        this.placementGhost.textContent = kinds[kind].label;
    }

    finishPlacement(kind, event, snapshot) {
        this.placementGhost.hidden = true;
        const position = event && this.placementPoint(kind, event, snapshot);
        if (position) this.insertWidget(kind, position, snapshot);
    }

    insertWidget(kind, position, snapshot = this.captureEditor()) {
        if (!snapshot || this.testing || !this.model.root) return;
        const parent = (position ? position.parent : this.insertionParent(kind))?.node;
        const document = snapshot.editor.document;
        const result = addWidget(document.getText(), this.model.root, kind,
            parent, this.editor.uri.path.base.replace(/\.xml$/i, ''), position);
        if (result) {
            this.pendingName = result.name;
            if (!this.applyEdits(snapshot, result.edits)) this.pendingName = undefined;
        }
    }

    applyAction(action, target) {
        const snapshot = this.captureEditor();
        if (!snapshot || this.testing || !this.selectedFrame || !actionTargets(action, this.targets).has(target)) return;
        const edits = writeAction(snapshot.editor.document.getText(), this.selectedFrame.node, action, target);
        this.applyEdits(snapshot, edits);
    }

    async openRuntimeSource({ uri, line, content }) {
        this.openingSource = uri;
        try {
            const { editor } = await this.editors.open(uri, { mode: 'activate' });
            if (content !== undefined && editor.document.getText().replace(/\r\n/g, '\n') !== content.replace(/\r\n/g, '\n')) {
                throw new Error('This source has changed since the preview ran. Rerun preview to locate the current handler or error.');
            }
            const start = { line: Math.max(0, line - 1), character: 0 };
            editor.selection = { start, end: start };
            editor.revealPosition(start);
            editor.focus();
        } finally {
            this.openingSource = undefined;
        }
    }

    openCode() {
        const frame = this.selectedFrame;
        if (!frame || !this.editor) return;
        const handler = this.handlers.get(frame.id);
        const node = handler?.node ?? frame.node;
        const { document } = this.editor;
        const start = document.positionAt(handler?.codeStart ?? node.start);
        this.editor.selection = { start, end: handler?.codeStart === undefined ? document.positionAt(node.end) : start };
        this.editor.revealPosition(start);
        this.editor.focus();
    }

    moveFrame(frame, x, y, snapshot, focusEditor) {
        if (this.testing) return;
        const edits = moveAnchor(snapshot.editor.document.getText(), frame.anchor, x, y);
        if (this.applyEdits(snapshot, edits) && focusEditor) snapshot.editor.focus();
    }

    applyEdits(snapshot, edits) {
        const { editor, version } = snapshot;
        const document = editor.document;
        if (!edits.length || editor !== this.editor || document.version !== version || editor.isReadonly) {
            return false;
        }
        const control = editor.getControl();
        control.pushUndoStop();
        const applied = editor.executeEdits(edits.map(({ start, end, newText }) => ({
            range: { start: document.positionAt(start), end: document.positionAt(end) },
            newText,
        })));
        control.pushUndoStop();
        return applied;
    }
}

module.exports = { FrameXmlPreview, previewId };
