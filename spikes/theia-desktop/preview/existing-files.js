const { button, input, node } = require('./llm-elements');

class ExistingFiles {
    constructor(list) {
        this.list = list;
        this.revision = 0;
        this.items = [];
        this.node = node('fieldset', 'studio-existing-files');
        this.node.append(node('legend', '', 'Files to share with the model'));
        this.title = node('p', 'studio-existing-title');
        this.title.setAttribute('role', 'status');
        this.refresh = button('Refresh files', () => this.reload());
        this.search = input('search', 'Filter files', 120);
        this.search.setAttribute('aria-label', 'Filter addon source files');
        this.search.oninput = () => this.filter();
        const actions = node('div', 'studio-llm-actions');
        actions.append(this.search, this.refresh);
        this.listing = node('div', 'studio-existing-list');
        this.node.append(this.title, actions, this.listing);
    }

    filter() {
        const term = this.search.value.trim().toLowerCase();
        this.items.forEach(({ entry, label }) => { label.hidden = !entry.path.toLowerCase().includes(term); });
    }

    async reload() {
        const revision = ++this.revision;
        const previous = this.project;
        const checked = new Set(this.selected.map(entry => entry.path));
        this.project = undefined;
        this.items = [];
        this.listing.replaceChildren();
        this.title.textContent = 'Finding the active addon…';
        try {
            const project = await this.list();
            if (revision !== this.revision) return;
            this.project = project;
            this.title.textContent = project.name + ' · ' + project.entries.length + ' Lua and XML files' +
                (project.limited ? ' · first 500 workspace entries inspected' : '') + '. Only checked files are sent.';
            this.items = project.entries.map(entry => {
                const check = node('input');
                check.type = 'checkbox';
                check.checked = previous?.folder.isEqual(project.folder) && checked.has(entry.path);
                const label = node('label');
                label.append(check, document.createTextNode(entry.path));
                return { entry, check, label };
            });
            this.listing.replaceChildren(...this.items.map(item => item.label));
            this.filter();
        } catch (error) {
            if (revision === this.revision) this.title.textContent = error.message;
        }
    }

    get selected() {
        return this.items.filter(item => item.check.checked).map(item => item.entry);
    }
}

module.exports = { ExistingFiles };
