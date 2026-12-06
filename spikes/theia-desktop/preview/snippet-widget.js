const { BaseWidget } = require('@theia/core/lib/browser/widgets/widget');
const { MonacoEditor } = require('@theia/monaco/lib/browser/monaco-editor');
const { button, field, input, node } = require('./llm-elements');
const { snippetLanguage, snippetLanguages, nameLimit, codeLimit } = require('./snippet-library');
require('./snippet-widget.css');

const snippetWidgetId = 'addon-studio.snippets';

function selectedCode(editors) {
    const editor = editors.currentEditor?.editor;
    if (!(editor instanceof MonacoEditor)) return undefined;
    const control = editor.getControl();
    const selection = control.getSelection();
    const model = control.getModel();
    if (!selection || selection.isEmpty() || !model) return undefined;
    const code = model.getValueInRange(selection);
    if (!code.trim()) return undefined;
    const signature = code.match(/^\s*(?:local\s+)?function\s+([\w.:]+)/)?.[1];
    return { code, name: signature ?? '', language: snippetLanguage(editor.uri.path.base) };
}

class SnippetWidget extends BaseWidget {
    constructor(library, editors) {
        super();
        this.library = library;
        this.editors = editors;
        this.id = snippetWidgetId;
        this.title.label = 'Snippets';
        this.title.caption = 'Reusable addon code';
        this.title.closable = true;
        this.title.iconClass = 'codicon codicon-library';
        this.node.classList.add('studio-snippets');

        const toolbar = node('div', 'studio-snippets-toolbar');
        this.search = input('search', 'Search snippets', 100);
        this.search.setAttribute('aria-label', 'Search snippets');
        this.search.oninput = () => this.renderList();
        toolbar.append(this.search, button('New snippet', () => this.showDraft()),
            button('Capture selection', () => this.capture()));
        this.list = node('ul', 'studio-snippets-list');
        this.list.setAttribute('aria-label', 'Saved snippets');

        const form = node('form', 'studio-snippet-form');
        this.name = input('text', 'e.g. Refresh guild roster', nameLimit);
        this.language = node('select');
        for (const [id, title] of Object.entries(snippetLanguages)) this.language.add(new Option(title, id));
        this.favorite = node('input');
        this.favorite.type = 'checkbox';
        this.code = node('textarea');
        this.code.maxLength = codeLimit;
        this.code.spellcheck = false;
        this.code.wrap = 'off';
        const meta = node('div', 'studio-snippet-meta');
        const favoriteLabel = field('Favorite', this.favorite);
        favoriteLabel.classList.add('studio-snippet-favorite');
        meta.append(field('Name', this.name), field('Language', this.language), favoriteLabel);
        const actions = node('div', 'studio-snippets-toolbar');
        const save = node('button', 'studio-author-button', 'Save snippet');
        save.type = 'submit';
        this.insert = button('Insert into editor', () => this.insertSelected());
        this.remove = button('Delete snippet', () => this.confirmDelete());
        this.status = node('p', 'studio-snippet-status');
        this.status.setAttribute('role', 'status');
        actions.append(save, this.insert, this.remove);
        form.append(meta, field('Code', this.code), actions, this.status);
        form.onsubmit = event => {
            event.preventDefault();
            this.save();
        };
        const body = node('div', 'studio-snippets-body');
        body.append(this.list, form);
        this.node.append(toolbar, body);
        this.showDraft(undefined, false);
        this.refresh();
    }

    onActivateRequest() {
        this.search.focus();
    }

    async refresh() {
        const revision = this.draftRevision;
        try {
            await this.library.refresh();
            if (!this.initialized && revision === this.draftRevision && !this.code.value && !this.name.value) {
                this.showDraft(this.library.list()[0], false);
            } else {
                this.renderList();
            }
            this.initialized = true;
        } catch (error) {
            this.status.textContent = error.message;
        }
    }

    capture(draft = selectedCode(this.editors)) {
        if (!draft) {
            this.status.textContent = 'Select source code in the editor first.';
            return;
        }
        if (draft.code.length > codeLimit) {
            this.status.textContent = 'Select a code block with 16,000 characters or fewer.';
            return;
        }
        this.showDraft(draft);
    }

    showDraft(draft, focus = true) {
        this.draftRevision = (this.draftRevision ?? 0) + 1;
        this.idInLibrary = draft?.id;
        this.name.value = draft?.name ?? '';
        this.language.value = draft?.language ?? snippetLanguage(this.editors.currentEditor?.editor.uri.path.base ?? '.lua');
        this.code.value = draft?.code ?? '';
        this.favorite.checked = !!draft?.favorite;
        this.remove.hidden = this.insert.disabled = !this.idInLibrary;
        this.deletePending = false;
        this.remove.textContent = 'Delete snippet';
        this.status.textContent = '';
        this.renderList();
        if (focus) this.name.focus();
    }

    renderList() {
        const query = this.search.value.trim().toLowerCase();
        const entries = this.library.list()
            .filter(entry => (entry.name + ' ' + snippetLanguages[entry.language] + ' ' + entry.code).toLowerCase().includes(query))
            .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
        this.list.replaceChildren(...entries.map(entry => {
            const item = node('li');
            const select = button((entry.favorite ? '★ ' : '') + entry.name, () => this.showDraft(entry, false));
            select.setAttribute('aria-pressed', String(entry.id === this.idInLibrary));
            item.append(select, node('small', '', snippetLanguages[entry.language]));
            return item;
        }));
        if (!entries.length) this.list.append(node('li', '', query ? 'No matching snippets' : 'No saved snippets'));
    }

    async save() {
        if (this.saving) return;
        this.saving = true;
        const revision = this.draftRevision;
        try {
            const saved = await this.library.save({ id: this.idInLibrary, name: this.name.value, language: this.language.value,
                code: this.code.value, favorite: this.favorite.checked });
            if (revision === this.draftRevision) {
                this.idInLibrary = saved.id;
                this.remove.hidden = this.insert.disabled = false;
                this.deletePending = false;
                this.remove.textContent = 'Delete snippet';
            }
            this.renderList();
            this.status.textContent = 'Snippet saved.';
        } catch (error) {
            this.status.textContent = error.message;
        } finally {
            this.saving = false;
        }
    }

    async confirmDelete() {
        if (this.saving) return;
        if (!this.deletePending) {
            this.deletePending = true;
            this.remove.textContent = 'Confirm delete';
            this.status.textContent = 'Click Confirm delete to remove this snippet.';
            return;
        }
        this.saving = true;
        const revision = this.draftRevision;
        try {
            await this.library.remove(this.idInLibrary);
            if (revision === this.draftRevision) this.showDraft();
            else this.renderList();
            this.status.textContent = 'Snippet deleted.';
        } catch (error) {
            this.status.textContent = error.message;
        } finally {
            this.saving = false;
        }
    }

    insertSelected() {
        const entry = this.library.list().find(item => item.id === this.idInLibrary);
        const editor = this.editors.currentEditor?.editor;
        if (!entry || !(editor instanceof MonacoEditor) || editor.isReadonly) {
            this.status.textContent = 'Open a writable file before inserting a snippet.';
            return;
        }
        if (entry.language !== 'text' && snippetLanguage(editor.uri.path.base) !== entry.language) {
            this.status.textContent = 'Open a ' + snippetLanguages[entry.language] + ' file to insert this snippet.';
            return;
        }
        const control = editor.getControl();
        const cursor = control.getSelection();
        if (!cursor || !control.getModel()) return;
        control.pushUndoStop();
        const applied = control.executeEdits('addonStudio.snippet', [{ range: cursor, text: entry.code, forceMoveMarkers: true }]);
        control.pushUndoStop();
        this.status.textContent = applied ? 'Snippet inserted.' : 'The snippet could not be inserted.';
        if (applied) editor.focus();
    }
}

module.exports = { SnippetWidget, snippetWidgetId, selectedCode };
