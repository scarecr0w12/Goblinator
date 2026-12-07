const { button, field, input, node } = require('./llm-elements');
const { providers, sections, modes } = require('./assistant-options');
const { bundledGuidance } = require('./assistant-bundled');

function select(values, label) {
    const control = node('select');
    control.setAttribute('aria-label', label);
    control.replaceChildren(...Object.entries(values).map(([value, text]) => new Option(text, value)));
    return control;
}

function check(label) {
    const control = node('input');
    control.type = 'checkbox';
    const wrapper = node('label', 'studio-assistant-checkbox');
    wrapper.append(control, document.createTextNode(' ' + label));
    return { control, wrapper };
}

function textarea(label, max) {
    const control = node('textarea');
    control.setAttribute('aria-label', label);
    control.maxLength = max;
    control.rows = 5;
    return control;
}

function lines(value) {
    return value.split(/\r?\n/).filter(line => line.trim());
}

class AssistantSettings {
    constructor(service, getRoots, importEditor, onChange, types) {
        this.service = service;
        this.getRoots = getRoots;
        this.importEditor = importEditor;
        this.onChange = onChange;
        this.types = types;
        this.type = types[0];
        this.entries = [];
        this.node = node('div', 'studio-assistant-settings-panel');
        this.node.dataset.settingGroup = this.type;
        this.fields = node('fieldset', 'studio-assistant-fields');
        this.status = node('p', 'studio-assistant-config-status');
        this.status.setAttribute('role', 'status');
        this.entry = select({}, 'Saved setting');
        this.entry.onchange = () => this.edit(this.items().find(value => value.id === this.entry.value));
        this.search = input('search', 'Filter by name or topic', 120);
        this.search.setAttribute('aria-label', 'Filter guidance');
        this.search.oninput = () => this.listEntries(this.entry.value);
        const toolbar = node('div', 'studio-library-toolbar');
        this.tabs = types.map(type => {
            const tab = button(sections[type], () => this.selectType(type));
            tab.dataset.libraryCategory = type;
            return tab;
        });
        if (types.length > 1) {
            toolbar.append(...this.tabs, this.search);
            this.entry.size = 7;
            this.entry.setAttribute('aria-label', 'Guidance entries');
        }
        const list = node('div', 'studio-library-list');
        list.append(field(types.length > 1 ? 'Guidance entries' : 'Saved ' + sections[this.type].toLowerCase(), this.entry));
        const create = button(types.length > 1 ? 'New custom entry' : 'New setting', () => {
            this.entry.value = '';
            this.edit();
            this.editor.querySelector('input')?.focus();
        });
        list.append(create);
        this.editor = node('div', 'studio-assistant-config-editor');
        this.remove = button('Delete setting', () => this.removeEntry());
        this.save = button('Save setting', () => this.saveEntry());
        this.actions = node('div', 'studio-llm-actions');
        this.actions.append(this.save, this.remove);
        const details = node('div', 'studio-library-details');
        details.append(this.editor, this.actions, this.status);
        const layout = node('div', types.length > 1 ? 'studio-library-layout' : 'studio-library-single');
        layout.append(list, details);
        this.fields.append(toolbar, layout);
        this.node.append(this.fields);
        this.render();
    }

    setEntries(entries) {
        const current = this.entry.value;
        this.entries = entries;
        this.render(current);
    }

    items() {
        return [...bundledGuidance.map(entry => ({ ...entry, bundled: true })), ...this.entries].filter(entry => entry.type === this.type);
    }

    selectType(type) {
        if (this.type === type) return;
        this.type = type;
        this.search.value = '';
        this.render();
    }

    listEntries(selected) {
        const filter = this.search.value.trim().toLowerCase();
        const matches = this.items().filter(entry => !filter || `${entry.name} ${entry.description ?? ''} ${entry.text ?? ''}`.toLowerCase().includes(filter));
        const options = matches.map(entry => new Option(entry.name + (entry.bundled ? ' · Built-in' : entry.workspace ? ' · Workspace' : ' · Custom'), entry.id));
        if (this.types.length === 1) options.unshift(new Option('New setting', ''));
        this.entry.replaceChildren(...options);
        this.entry.value = selected ?? matches[0]?.id ?? '';
        if (selected && ![...this.entry.options].some(item => item.value === selected)) this.entry.value = matches[0]?.id ?? '';
        this.edit(this.items().find(entry => entry.id === this.entry.value));
    }

    render(selected) {
        for (const tab of this.tabs) tab.setAttribute('aria-pressed', String(tab.dataset.libraryCategory === this.type));
        this.listEntries(this.types.length === 1 ? selected ?? '' : selected);
    }

    edit(setting) {
        this.editor.replaceChildren();
        this.status.textContent = '';
        this.actions.hidden = !!setting?.bundled;
        if (setting?.bundled) {
            this.editor.append(node('h3', '', setting.name), node('p', '', setting.description),
                node('pre', 'studio-library-instructions', setting.text));
            for (const url of setting.links ?? []) {
                const link = node('a', '', new URL(url).hostname + new URL(url).pathname);
                link.href = url;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                this.editor.append(link);
            }
            this.editor.append(button('Customize a copy', () => {
                this.entry.value = '';
                this.edit({ ...setting, id: undefined, bundled: false, enabled: false, name: setting.name + ' (copy)' });
                this.editor.querySelector('input')?.focus();
            }));
            return;
        }
        const type = this.type;
        const name = input('text', '', 80);
        name.value = setting?.name ?? '';
        this.editor.append(field('Name', name));
        let values;
        if (type === 'provider') values = this.providerFields(setting);
        else if (type === 'mcp') values = this.mcpFields(setting);
        else values = this.contextFields(type, setting, name);
        this.read = () => ({ id: setting?.id, type, name: name.value, ...values() });
        this.remove.disabled = !setting?.id;
    }

    providerFields(setting) {
        const provider = select(Object.fromEntries(Object.entries(providers).map(([id, value]) => [id, value.label])), 'Provider protocol');
        const endpoint = input('url', '', 2048);
        const model = input('text', '', 160);
        provider.value = setting?.provider ?? 'compatible';
        endpoint.value = setting?.endpoint ?? providers[provider.value].endpoint;
        model.value = setting?.model ?? '';
        provider.onchange = () => { endpoint.value = providers[provider.value].endpoint; };
        this.editor.append(field('Provider', provider), field('Base URL', endpoint), field('Model ID', model));
        return () => ({ provider: provider.value, endpoint: endpoint.value, model: model.value });
    }

    contextFields(type, setting, name) {
        const roots = { '': 'All workspaces', ...Object.fromEntries(this.getRoots().map(({ resource }) =>
            [resource.toString(), resource.path.toString()])) };
        if (setting?.workspace && !roots[setting.workspace]) roots[setting.workspace] = setting.workspace;
        const scope = select(roots, 'Setting scope');
        scope.value = setting?.workspace ?? '';
        const body = textarea(type === 'prompt' ? 'Prompt text' : 'Instructions', 8000);
        body.value = setting?.text ?? '';
        this.editor.append(field('Scope', scope));
        const mode = select(modes, 'Agent mode');
        mode.value = setting?.mode ?? 'any';
        if (type === 'agent') this.editor.append(field('Agent mode', mode));
        const enabled = check('Apply this rule automatically in scope');
        enabled.control.checked = setting?.enabled ?? true;
        if (type === 'rule') this.editor.append(enabled.wrapper);
        const importButton = button('Use open Markdown file', () => {
            const source = this.importEditor();
            if (!source || source.text.length > body.maxLength) {
                this.status.textContent = 'Open a Markdown or text file of up to 8,000 characters.';
                return;
            }
            body.value = source.text;
            if (!name.value.trim()) name.value = source.name;
            this.status.textContent = 'Review the imported text before saving.';
            body.focus();
        });
        this.editor.append(field(type === 'prompt' ? 'Prompt text' : 'Instructions', body), importButton);
        return () => ({ workspace: scope.value, text: body.value, mode: mode.value, enabled: enabled.control.checked });
    }

    mcpFields(setting) {
        const transport = select({ http: 'Streamable HTTP', stdio: 'Local executable (stdio)' }, 'MCP transport');
        transport.value = setting?.transport ?? 'http';
        const url = input('url', 'https://example.com/mcp', 2048);
        const command = input('text', '', 1024);
        const args = textarea('Executable arguments', 32000);
        const tools = textarea('Allowed tool names', 2000);
        url.value = setting?.url ?? '';
        command.value = setting?.command ?? '';
        args.value = setting?.args?.join('\n') ?? '';
        tools.value = setting?.tools?.join('\n') ?? '';
        const urlField = field('MCP URL', url);
        const commandField = field('Executable path', command);
        const argsField = field('Arguments (one per line)', args);
        const token = input('password', '', 2048);
        const tokenField = field('Discovery token (optional)', token);
        const sync = () => {
            urlField.hidden = tokenField.hidden = transport.value !== 'http';
            commandField.hidden = argsField.hidden = transport.value !== 'stdio';
        };
        transport.onchange = sync;
        sync();
        const discovered = node('div', 'studio-assistant-discovered');
        const discover = button('Inspect saved server', () => this.perform(async () => {
            const tokenValue = token.value;
            token.value = '';
            const result = await this.service.inspectMcp(setting?.id, tokenValue);
            discovered.replaceChildren(...result.tools.map(tool => {
                const choice = check(tool.name + (tool.description ? ' · ' + tool.description : ''));
                choice.control.checked = lines(tools.value).includes(tool.name);
                choice.control.onchange = () => {
                    const names = new Set(lines(tools.value));
                    if (choice.control.checked) names.add(tool.name);
                    else names.delete(tool.name);
                    tools.value = [...names].join('\n');
                };
                return choice.wrapper;
            }));
            this.status.textContent = result.tools.length + (result.limited ? '+ tools found.' : ' tools found.') + ' Save the names you want to allow.';
        }));
        discover.disabled = !setting;
        this.editor.append(field('Transport', transport), urlField, commandField, argsField,
            field('Allowed tool names (one per line)', tools), tokenField, discover, discovered);
        return () => ({ transport: transport.value, url: url.value, command: command.value, args: lines(args.value), tools: lines(tools.value).map(value => value.trim()) });
    }

    saveEntry() {
        this.perform(async () => {
            const draft = this.read();
            const entries = await this.service.saveAssistantSetting(draft);
            const item = draft.id ? entries.find(entry => entry.id === draft.id) : entries.at(-1);
            this.entries = entries;
            this.search.value = '';
            this.render(item.id);
            this.onChange(entries, this);
            this.status.textContent = 'Setting saved.';
        });
    }

    removeEntry() {
        const id = this.entry.value;
        if (id) this.perform(async () => {
            this.setEntries(await this.service.removeAssistantSetting(id));
            this.onChange(this.entries, this);
            this.status.textContent = 'Setting deleted.';
        });
    }

    async perform(action) {
        if (this.fields.disabled) return;
        this.fields.disabled = true;
        this.status.textContent = 'Working…';
        try { await action(); }
        catch (error) { this.status.textContent = error.message || 'The setting could not be updated.'; }
        finally { this.fields.disabled = false; }
    }
}

module.exports = { AssistantSettings, select, check };
