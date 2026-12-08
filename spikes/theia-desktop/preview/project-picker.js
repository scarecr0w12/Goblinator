const { BaseWidget } = require('@theia/core/lib/browser/widgets/widget');
const { FileUri } = require('@theia/core/lib/common/file-uri');
const { default: URI } = require('@theia/core/lib/common/uri');
const { node, field } = require('./llm-elements');
const { targets } = require('./toc');
require('./project-picker.css');

const projectPickerId = 'goblinator.projects';

function button(label, action, className) {
    const control = node('button', className, label);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
}

class ProjectPicker extends BaseWidget {
    constructor(actions) {
        super();
        this.actions = actions;
        this.id = projectPickerId;
        this.title.label = 'Projects';
        this.title.iconClass = 'codicon codicon-folder-library';
        this.title.closable = true;
        this.node.classList.add('goblinator-project-picker');

        const frame = node('div', 'goblinator-project-frame');
        const content = node('div', 'goblinator-project-content');
        const identity = node('header', 'goblinator-project-brand');
        const mark = node('span', 'goblinator-project-mark');
        mark.setAttribute('aria-hidden', 'true');
        identity.append(mark, node('span', '', 'Goblinator'));
        this.heading = node('h1', '', 'Set up your workspace');
        this.heading.tabIndex = -1;

        const controls = node('div', 'goblinator-project-actions');
        this.createToggle = button('New addon project', () => this.showForm('create'), 'goblinator-project-primary');
        this.createToggle.setAttribute('aria-controls', 'goblinator-new-project');
        this.createToggle.setAttribute('aria-expanded', 'false');
        this.importToggle = button('Import addon', () => this.showForm('import'));
        this.importToggle.setAttribute('aria-controls', 'goblinator-import-project');
        this.importToggle.setAttribute('aria-expanded', 'false');
        const folder = button('Open folder…', () => this.run(actions.openFolder));
        const workspace = button('Open workspace file…', () => this.run(actions.openWorkspaceFile));
        controls.append(this.createToggle, this.importToggle, folder, workspace);
        this.createForm = this.buildForm(false);
        this.importForm = this.buildForm(true);

        const recent = node('section', 'goblinator-project-recent');
        recent.setAttribute('aria-labelledby', 'goblinator-recent-heading');
        const recentHeading = node('h2', '', 'Recent projects');
        recentHeading.id = 'goblinator-recent-heading';
        this.recent = node('div', 'goblinator-recent-items');
        recent.append(recentHeading, this.recent);
        this.feedback = node('p', 'goblinator-project-feedback');
        this.feedback.setAttribute('role', 'status');
        this.feedback.hidden = true;
        const close = button(actions.hasProject ? 'Return to workspace' : 'Continue without a project', () => this.dispose(),
            'goblinator-project-dismiss');
        content.append(identity, this.heading, controls, this.createForm, this.importForm, this.feedback, recent, close);
        const art = node('div', 'goblinator-project-art');
        art.setAttribute('aria-hidden', 'true');
        frame.append(content, art);
        this.node.append(frame);
    }

    buildForm(importing) {
        const form = node('form', 'goblinator-project-form');
        form.id = importing ? 'goblinator-import-project' : 'goblinator-new-project';
        form.hidden = true;
        const title = node('h2', '', importing ? 'Import an existing addon' : 'Create an addon');
        title.id = form.id + '-title';
        form.setAttribute('aria-labelledby', title.id);
        form.append(title);
        const name = node('input');
        if (importing) {
            form.append(node('p', '', 'Choose the development folder that contains the addon’s .toc file. Goblinator opens the source files in place.'));
        } else {
            name.required = true;
            name.maxLength = 48;
            form.append(field('Addon name', name));
        }
        const target = node('select');
        for (const profile of targets) target.add(new Option(profile.label, profile.id));
        const parent = node('input');
        parent.required = true;
        parent.placeholder = importing ? 'Folder containing the addon manifest' : 'Folder to create the addon in';
        const browse = button('Browse…', () => this.run(async () => {
            const uri = await this.actions.chooseFolder(importing);
            if (uri) parent.value = FileUri.fsPath(uri);
        }));
        const location = node('div', 'goblinator-project-location');
        location.append(field(importing ? 'Addon folder' : 'Parent folder', parent), browse);
        const assistant = node('input');
        assistant.type = 'checkbox';
        const optional = node('label', 'goblinator-project-assistant');
        optional.append(assistant, 'Set up an LLM connection after opening');
        const create = node('button', 'goblinator-project-primary', importing ? 'Import and open' : 'Create and open');
        create.type = 'submit';
        form.append(field('WoW target', target), location, optional, create);
        form.addEventListener('submit', event => {
            event.preventDefault();
            const folder = parent.value.trim();
            this.run(() => importing ? this.actions.importAddon(folder, target.value, assistant.checked) :
                this.actions.create(name.value.trim(), target.value, folder, assistant.checked));
        });
        return form;
    }

    showForm(mode) {
        const importing = mode === 'import';
        const form = importing ? this.importForm : this.createForm;
        const open = form.hidden;
        this.importForm.hidden = !importing || !open;
        this.createForm.hidden = importing || !open;
        this.importToggle.setAttribute('aria-expanded', String(!this.importForm.hidden));
        this.createToggle.setAttribute('aria-expanded', String(!this.createForm.hidden));
        this.feedback.hidden = true;
        (open ? form.querySelector('input') : importing ? this.importToggle : this.createToggle).focus();
    }

    async refresh() {
        this.recent.replaceChildren(node('p', 'goblinator-project-empty', 'Loading recent projects…'));
        try {
            const uris = (await this.actions.recent()).map(value => new URI(value)).filter(uri => uri.scheme === 'file').slice(0, 5);
            if (this.isDisposed) return;
            this.recent.replaceChildren(...(uris.length ? uris.map(uri => this.recentButton(uri)) :
                [node('p', 'goblinator-project-empty', 'Projects you open will appear here.')]))
        } catch {
            if (!this.isDisposed) this.recent.replaceChildren(node('p', 'goblinator-project-empty',
                'Recent projects are unavailable. Open a folder or workspace file to continue.'));
        }
    }

    recentButton(uri) {
        const location = FileUri.fsPath(uri);
        const row = button('', () => this.run(() => this.actions.openRecent(uri)), 'goblinator-project-row');
        row.title = location;
        row.append(node('span', 'codicon codicon-folder-open'),
            node('span', 'goblinator-project-row-name', uri.path.base || location),
            node('span', 'goblinator-project-row-path', location));
        return row;
    }

    async run(action) {
        if (this.busy) return;
        this.busy = true;
        this.node.setAttribute('aria-busy', 'true');
        this.feedback.hidden = true;
        try {
            await action();
        } catch (error) {
            if (!this.isDisposed) {
                this.feedback.textContent = error.message || 'The project could not be opened.';
                this.feedback.hidden = false;
            }
        } finally {
            this.busy = false;
            this.node.removeAttribute('aria-busy');
        }
    }

    onActivateRequest(message) {
        super.onActivateRequest(message);
        this.heading.focus({ preventScroll: true });
    }
}

module.exports = { ProjectPicker, projectPickerId };
