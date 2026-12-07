const { field, input, node, button } = require('./llm-elements');
const { select, check } = require('./assistant-settings');
const { bundledAgents, bundledGuidance } = require('./assistant-bundled');
const { localTools } = require('./assistant-tool-catalog');
require('./assistant-controls.css');

function choices(control, entries, empty, selected) {
    control.replaceChildren(...(empty === undefined ? [] : [new Option(empty, '')]),
        ...entries.map(entry => new Option(entry.name, entry.id)));
    if ([...control.options].some(option => option.value === selected)) control.value = selected;
}

class AssistantControls {
    constructor(changeAgent, usePrompt, loadProvider) {
        this.entries = [];
        this.node = node('fieldset', 'studio-assistant-controls');
        this.profile = select({}, 'Saved provider');
        this.profile.onchange = () => {
            const value = this.entries.find(entry => entry.type === 'provider' && entry.id === this.profile.value);
            if (value) loadProvider(value);
        };
        this.providerField = field('Saved provider', this.profile);
        this.agent = select({}, 'Assistant agent');
        this.agent.onchange = () => {
            const value = this.agents.find(agent => agent.id === this.agent.value);
            if (value) changeAgent(value);
        };
        this.prompt = select({}, 'Saved prompt');
        const applyPrompt = button('Use prompt', () => {
            const template = this.visible.find(entry => entry.type === 'prompt' && entry.id === this.prompt.value);
            if (template) usePrompt(template.text);
        });
        const toolbar = node('div', 'studio-llm-actions');
        toolbar.append(field('Agent', this.agent), field('Prompt template', this.prompt), applyPrompt);

        this.details = node('section', 'studio-assistant-context');
        this.ruleList = node('p', 'studio-assistant-rule-list');
        this.skillList = node('details', 'studio-assistant-skills');
        const builtIn = node('details', 'studio-local-tool-choices');
        const useReference = button('Select WoW Reference tools', () => {
            for (const option of this.tools) if (!option.project) option.control.checked = true;
        });
        builtIn.append(node('summary', '', 'Built-in tools for the next request'), useReference,
            node('p', '', 'Project tools receive the current manifest and any files selected for Edit.'));
        this.tools = Object.entries(localTools).map(([id, tool]) => {
            const option = check(tool.label);
            option.control.value = id;
            option.wrapper.title = tool.description;
            builtIn.append(option.wrapper);
            return { id, ...tool, ...option };
        });
        this.mcp = select({}, 'MCP server for next request');
        this.mcpToken = input('password', '', 2048);
        this.tokenField = field('MCP token (session only)', this.mcpToken);
        this.mcpPermission = check('Allow this server’s listed tools for the next request');
        this.mcp.onchange = () => this.syncServer();
        this.mcpHelp = node('p', 'studio-assistant-mcp-help');
        this.details.append(node('h2', '', 'Context and tools'), this.ruleList, this.skillList, builtIn, field('MCP server', this.mcp),
            this.tokenField, this.mcpPermission.wrapper, this.mcpHelp);
        this.node.append(toolbar, this.details);
    }

    get selectedSkills() {
        return [...this.skillList.querySelectorAll('input:checked')].map(input => input.value);
    }

    refresh(entries, workspace, mode) {
        this.entries = entries;
        const custom = entries.filter(entry => !entry.workspace || entry.workspace === workspace);
        this.visible = [...custom, ...bundledGuidance];
        this.agents = [...bundledAgents, ...custom.filter(entry => entry.type === 'agent')];
        const currentAgent = this.agents.find(agent => agent.id === this.agent.value);
        choices(this.agent, this.agents, undefined, currentAgent && ['any', mode].includes(currentAgent.mode) ? currentAgent.id : 'addon-dev');
        choices(this.profile, entries.filter(entry => entry.type === 'provider'), 'Manual connection', this.profile.value);
        choices(this.prompt, this.visible.filter(entry => entry.type === 'prompt'), 'Choose a template', this.prompt.value);
        choices(this.mcp, entries.filter(entry => entry.type === 'mcp' && entry.tools.length), 'No external server', this.mcp.value);
        const checked = this.selectedSkills;
        const activeRules = this.visible.filter(entry => entry.type === 'rule' && entry.enabled);
        this.ruleList.textContent = activeRules.length ? 'Active rules · ' + activeRules.map(rule => rule.name).join(', ') : 'No active rules in this workspace.';
        const skills = this.visible.filter(entry => entry.type === 'skill');
        this.skillList.replaceChildren(node('summary', '', 'Skills for this task (up to four)'), ...skills.map(skill => {
            const option = check(skill.name);
            option.wrapper.title = skill.description ?? '';
            option.control.value = skill.id;
            option.control.checked = checked.includes(skill.id);
            option.control.onchange = () => {
                if (this.selectedSkills.length > 4) option.control.checked = false;
            };
            return option.wrapper;
        }));
        for (const option of this.tools) {
            option.wrapper.hidden = option.project && (mode === 'draft' || (option.files && mode !== 'edit'));
            if (option.wrapper.hidden) option.control.checked = false;
        }
        this.syncServer();
    }

    syncServer() {
        const server = this.entries.find(entry => entry.type === 'mcp' && entry.id === this.mcp.value);
        this.tokenField.hidden = server?.transport !== 'http';
        this.mcpPermission.wrapper.hidden = !server;
        this.mcpPermission.control.checked = false;
        this.mcpToken.value = '';
        this.mcpHelp.textContent = server ? 'Allowed tools · ' + server.tools.join(', ') + '. Selected tools can receive task data.' : '';
    }

    request(workspace) {
        const allowMcp = this.mcpPermission.control.checked;
        const local = this.tools.filter(option => option.control.checked && !option.wrapper.hidden);
        if (allowMcp && local.some(tool => tool.project)) throw new Error('Choose local project tools or an external MCP server for this request.');
        const data = {
            workspace, agentId: this.agent.value || 'addon-dev', skillIds: this.selectedSkills,
            localToolIds: local.map(tool => tool.id),
            ...(allowMcp && { mcpId: this.mcp.value, mcpKey: this.mcpToken.value }),
        };
        for (const option of local) option.control.checked = false;
        this.mcpPermission.control.checked = false;
        this.mcpToken.value = '';
        return data;
    }
}

function showActivity(panel, reply) {
    const items = [...(reply?.context ?? []).map(item => item.type + ' · ' + item.name),
        ...(reply?.trace ?? []).map(item => item.label + (item.failed ? ' · failed' : ' · completed'))];
    const list = node('ul');
    list.append(...items.map(text => node('li', '', text)));
    panel.replaceChildren(node('summary', '', 'Request activity' + (reply?.trace?.length ? ' · ' + reply.trace.length + ' tool calls' : '')), list);
    panel.hidden = !items.length;
}

module.exports = { AssistantControls, showActivity };
