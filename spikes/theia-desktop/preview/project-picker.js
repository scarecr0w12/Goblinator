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
        this.heading = node('h1', '', 'Open a project');
        this.heading.tabIndex = -1;

        const controls = node('div', 'goblinator-project-actions');
        this.createToggle = button('New addon project', () => this.showCreate(this.createForm.hidden), 'goblinator-project-primary');
        this.createToggle.setAttribute('aria-controls', 'goblinator-new-project');
        this.createToggle.setAttribute('aria-expanded', 'false');
        const folder = button('Open folder…', () => this.run(actions.openFolder));
        const workspace = button('Open workspace file…', () => this.run(actions.openWorkspaceFile));
        controls.append(this.createToggle, folder, workspace);
        const form = this.buildForm();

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
        content.append(identity, this.heading, controls, form, this.feedback, recent, close);
        const art = node('div', 'goblinator-project-art');
        art.setAttribute('aria-hidden', 'true');
        frame.append(content, art);
        this.node.append(frame);
    }

    buildForm() {
        this.createForm = node('form', 'goblinator-project-form');
        this.createForm.id = 'goblinator-new-project';
        this.createForm.hidden = true;
        this.nameInput = node('input');
        this.nameInput.required = true;
        this.nameInput.maxLength = 48;
        const target = node('select');
        for (const profile of targets) target.add(new Option(profile.label, profile.id));
        const parent = node('input');
        parent.required = true;
        parent.placeholder = 'Folder to create the addon in';
        const browse = button('Browse…', () => this.run(async () => {
            const uri = await this.actions.chooseParent();
            if (uri) parent.value = FileUri.fsPath(uri);
        }));
        const location = node('div', 'goblinator-project-location');
        location.append(field('Parent folder', parent), browse);
        const create = node('button', 'goblinator-project-primary', 'Create and open');
        create.type = 'submit';
        this.createForm.append(field('Addon name', this.nameInput), field('WoW target', target), location, create);
        this.createForm.addEventListener('submit', event => {
            event.preventDefault();
            this.run(() => this.actions.create(this.nameInput.value.trim(), target.value, parent.value.trim()));
        });
        return this.createForm;
    }

    showCreate(open) {
        this.createForm.hidden = !open;
        this.createToggle.setAttribute('aria-expanded', String(open));
        (open ? this.nameInput : this.createToggle).focus();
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
