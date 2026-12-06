const { BaseWidget } = require('@theia/core/lib/browser/widgets/widget');
const { FrameCanvas } = require('./frame-canvas');
const { button, node } = require('./llm-elements');
const { renderDiff } = require('./review-diff');
const { LuaPreview } = require('./lua-preview');
const { evidencePanel, showEvidence } = require('./api-evidence');
const { showActivity } = require('./assistant-controls');
require('./draft-review.css');

const draftReviewId = 'addon-studio.addon-proposal';

class DraftReview extends BaseWidget {
    constructor(apply, openSource, runtime, sources) {
        super();
        this.id = draftReviewId;
        this.title.label = 'Addon Proposal';
        this.title.caption = 'Review generated addon files';
        this.title.iconClass = 'codicon codicon-diff-added';
        this.title.closable = true;
        this.node.classList.add('studio-draft');
        this.apply = apply;
        this.openSource = openSource;

        this.heading = node('h2');
        this.heading.tabIndex = -1;
        this.summary = node('p', 'studio-draft-summary');
        this.destination = node('p', 'studio-draft-destination');
        this.status = node('p', 'studio-draft-status');
        this.status.setAttribute('role', 'status');
        this.approve = button('Approve and create files', () => this.publish());
        this.discard = button('Discard proposal', () => this.close());
        const actions = node('div', 'studio-draft-actions');
        actions.append(this.approve, this.discard);
        const header = node('header', 'studio-draft-header');
        this.apiEvidence = evidencePanel('Proposed Lua API references');
        this.activity = node('details', 'studio-assistant-activity');
        header.append(this.heading, this.summary, this.destination, actions, this.status, this.apiEvidence, this.activity);

        this.files = node('div', 'studio-draft-files');
        this.files.setAttribute('role', 'group');
        this.files.setAttribute('aria-label', 'Proposed new files');
        this.code = node('pre', 'studio-draft-code');
        this.code.tabIndex = 0;
        const changes = node('section', 'studio-draft-changes');
        this.changes = node('h3', '', 'Files to add');
        changes.append(this.changes, this.files, this.code);

        const canvas = node('div', 'addon-studio-preview-canvas');
        this.canvas = canvas;
        canvas.dataset.mode = 'scene';
        const stage = node('div', 'studio-preview-stage');
        const layer = node('div', 'studio-design-layer');
        stage.append(layer);
        canvas.append(stage);
        this.preview = new FrameCanvas(layer, { select: () => {} });
        this.note = node('p', 'studio-draft-note');
        const zoom = node('select', 'studio-preview-zoom');
        zoom.setAttribute('aria-label', 'Proposed layout zoom');
        zoom.replaceChildren(...['0.5', '0.75', '1'].map(scale => new Option(Number(scale) * 100 + '%', scale)));
        zoom.value = '1';
        zoom.onchange = () => {
            canvas.style.setProperty('--studio-zoom', zoom.value);
            this.lua.setZoom(zoom.value);
        };
        this.layoutPicker = node('select', 'studio-preview-zoom studio-review-layout-picker');
        this.layoutPicker.setAttribute('aria-label', 'FrameXML file to preview');
        this.layoutPicker.onchange = () => this.showLayout(this.layoutPicker.value);
        const previewTitle = node('div', 'studio-draft-preview-title');
        this.runLua = button('Run Lua preview', () => this.lua.run());
        this.runLua.dataset.luaPreview = 'proposal';
        this.lua = new LuaPreview(runtime, 'proposal', () => sources.proposal(this.proposal.draft, this.proposal.root), active => {
            this.runLua.hidden = active;
            this.note.hidden = active;
            this.layoutPicker.hidden = active || this.layouts.length < 2;
            this.showLayout(this.layoutPicker.value || this.layouts[0]?.name);
        });
        this.toDispose.push(this.lua);
        previewTitle.append(node('h3', '', 'Layout preview'), this.runLua, this.layoutPicker, zoom);
        const layout = node('section', 'studio-draft-layout');
        layout.append(previewTitle, this.note, canvas, this.lua.node);
        const body = node('div', 'studio-draft-body');
        body.append(changes, layout);
        this.node.append(header, body);
    }

    showProposal(draft, root, apiEvidence) {
        if (this.publishing) throw new Error('Wait for the active proposal to finish applying.');
        this.lua.stop();
        this.proposal = { draft, root };
        const editing = !!draft.snapshot;
        this.heading.textContent = draft.name;
        this.summary.textContent = draft.summary;
        showEvidence(this.apiEvidence, apiEvidence);
        showActivity(this.activity, draft.assistantRun);
        this.apiEvidence.open = false;
        this.destination.textContent = draft.target.label + ' · ' + (editing ? root : root.resolve(draft.name)).path.toString();
        this.status.textContent = editing
            ? 'Review each diff. Approval applies the changes in your editors.'
            : 'Review the layout and source before creating these three files.';
        this.changes.textContent = editing ? 'File diffs' : 'Files to add';
        this.files.setAttribute('aria-label', this.changes.textContent);
        this.approve.textContent = editing ? 'Approve and apply edits' : 'Approve and create files';
        this.approve.disabled = false;
        this.discard.textContent = 'Discard proposal';
        this.layouts = draft.layouts ?? [{ name: draft.files[1].name, data: draft.layout, changed: true }];
        this.layoutPicker.replaceChildren(...this.layouts.map(view => new Option(view.name, view.name)));
        this.layoutPicker.hidden = this.layouts.length < 2;
        this.showLayout(this.layouts[0]?.name);
        this.files.replaceChildren(...draft.files.map(file => {
            const control = button((editing ? '' : '+ ') + file.name, () => this.showFile(file));
            control.dataset.file = file.name;
            return control;
        }));
        this.showFile(draft.files.find(file => file.layout) ?? draft.files[editing ? 0 : 1]);
    }

    showLayout(name) {
        const layout = this.layouts.find(view => view.name === name);
        this.canvas.hidden = !this.lua.node.hidden || !layout?.data.frames?.length;
        this.preview.show(layout?.data.frames ?? [], false, false, new Map(), new Map());
        if (layout) this.layoutPicker.value = name;
        this.note.textContent = !layout || !layout.data.frames?.length ? 'Run Lua preview to see any widgets created by the proposal.'
                : (layout.changed ? 'Proposed layout · ' : 'Current layout (Lua-only edits) · ') + name +
                    '. Run Lua preview to test supported callbacks.' +
                    (layout.data.omitted ? ' ' + layout.data.omitted + ' widgets without literal sizes are hidden.' : '');
    }

    showFile(file) {
        const editing = file.original !== undefined;
        this.code.classList.toggle('studio-unified-diff', editing);
        if (editing) renderDiff(this.code, file);
        else this.code.textContent = file.content;
        this.code.setAttribute('aria-label', (editing ? 'Diff for ' : 'Added source for ') + file.name);
        this.code.scrollTop = 0;
        this.code.scrollLeft = 0;
        if (file.layout) this.showLayout(file.name);
        [...this.files.children].forEach(control =>
            control.setAttribute('aria-pressed', String(control.dataset.file === file.name)));
    }

    async publish() {
        if (this.publishing || !this.proposal || this.approve.disabled) return;
        const { draft, root } = this.proposal;
        this.lua.stop();
        this.publishing = this.approve.disabled = this.discard.disabled = true;
        this.title.closable = false;
        this.status.textContent = draft.snapshot ? 'Checking the source and applying edits…' : 'Creating approved addon files…';
        try {
            await this.apply(draft, root);
        } catch (error) {
            this.status.textContent = error.message || 'The proposal could not be applied.';
            this.approve.disabled = false;
            return;
        } finally {
            this.publishing = this.discard.disabled = false;
            this.title.closable = true;
        }
        this.discard.textContent = 'Close review';
        this.status.textContent = draft.snapshot
            ? 'Applied edits to ' + draft.files.length + (draft.files.length === 1 ? ' editor.' : ' editors.') + ' Use Save to write the changes.'
            : 'Created ' + draft.files.length + ' addon files.';
        try {
            await this.openSource(draft, root);
        } catch {
            this.status.textContent += ' Open the FrameXML from Explorer to continue editing.';
        }
    }

    onActivateRequest(message) {
        super.onActivateRequest(message);
        this.heading.focus();
    }

    onCloseRequest(message) {
        if (!this.publishing) super.onCloseRequest(message);
    }
}

module.exports = { DraftReview, draftReviewId };
