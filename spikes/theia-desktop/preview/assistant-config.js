const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { isAbsolute } = require('node:path');
const { providers, sections, modes } = require('./assistant-options');
const { bundledGuidance } = require('./assistant-bundled');

const maxStore = 512000;
const maxEntries = 80;
const idPattern = /^[a-f0-9-]{36}$/;
const toolName = /^[A-Za-z0-9_.-]{1,96}$/;

function boundedText(value, limit, label, optional = false) {
    if (typeof value !== 'string' || value.length > limit || value.includes('\0') || (!optional && !value.trim())) {
        throw new Error('Enter ' + label + ' within ' + limit + ' characters.');
    }
    return value.trim();
}

function endpointUrl(value) {
    let url;
    try { url = new URL(boundedText(value, 2048, 'a valid server URL')); }
    catch { throw new Error('Enter a valid server URL.'); }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.search || url.hash || url.username || url.password) {
        throw new Error('Use HTTPS or loopback HTTP. Enter credentials separately from the URL.');
    }
    return url;
}

function normalizeEntry(draft) {
    if (!draft || !Object.hasOwn(sections, draft.type)) throw new Error('Choose an assistant setting type.');
    const { type } = draft;
    const basic = { type, name: boundedText(draft.name, 80, 'a setting name') };
    if (type === 'provider') {
        if (!Object.hasOwn(providers, draft.provider)) throw new Error('Choose a provider.');
        return { ...basic, provider: draft.provider, endpoint: endpointUrl(draft.endpoint).href,
            model: boundedText(draft.model, 160, 'a model ID') };
    }
    if (type === 'mcp') {
        const tools = draft.tools ?? [];
        if (!Array.isArray(tools) || tools.length > 20 || tools.some(value => typeof value !== 'string' || !toolName.test(value))) {
            throw new Error('Choose up to 20 MCP tool names.');
        }
        const server = { ...basic, transport: draft.transport, tools: [...new Set(tools)] };
        if (draft.transport === 'http') return { ...server, url: endpointUrl(draft.url).href };
        if (draft.transport !== 'stdio') throw new Error('Choose the MCP transport.');
        const command = boundedText(draft.command, 1024, 'an executable path');
        const args = draft.args ?? [];
        if (!isAbsolute(command) || (process.platform === 'win32' && !/\.exe$/i.test(command))) {
            throw new Error('Choose an absolute executable path (an .exe on Windows).');
        }
        if (!Array.isArray(args) || args.length > 32 || args.some(arg => typeof arg !== 'string' || arg.length > 1024 || arg.includes('\0'))) {
            throw new Error('Enter up to 32 executable arguments, one per line.');
        }
        return { ...server, command, args };
    }
    const workspace = boundedText(draft.workspace ?? '', 2048, 'a workspace URI', true);
    if (workspace && !workspace.startsWith('file:')) throw new Error('Choose a local workspace scope.');
    const entry = { ...basic, workspace, text: boundedText(draft.text, 8000, 'Markdown instructions or prompt text') };
    if (type === 'agent') {
        if (!Object.hasOwn(modes, draft.mode)) throw new Error('Choose an agent mode.');
        return { ...entry, mode: draft.mode };
    }
    return type === 'rule' ? { ...entry, enabled: draft.enabled === true } : entry;
}

function inScope(entry, workspace) {
    return !entry.workspace || entry.workspace === workspace;
}

function resolveContext(entries, request) {
    if (request.kind === 'test') return [];
    const visible = [...bundledGuidance, ...entries.filter(entry => inScope(entry, request.workspace))];
    const agent = visible.find(entry => entry.type === 'agent' && entry.id === request.agentId);
    if (request.agentId && (!agent || (agent.mode !== 'any' && agent.mode !== request.kind))) {
        throw new Error('Choose an agent for this mode and workspace.');
    }
    const ids = request.skillIds ?? [];
    if (!Array.isArray(ids) || ids.length > 4 || ids.some(id => typeof id !== 'string')) throw new Error('Choose up to four skills.');
    const skills = [...new Set(ids)].map(id => visible.find(entry => entry.type === 'skill' && entry.id === id));
    if (skills.some(skill => !skill)) throw new Error('One of the selected skills is unavailable in this workspace.');
    const rules = visible.filter(entry => entry.type === 'rule' && entry.enabled).sort((a, b) => Number(!!a.workspace) - Number(!!b.workspace));
    const active = [agent, ...rules, ...skills]
        .filter(entry => entry?.text);
    if (active.reduce((size, item) => size + item.text.length, 0) > 32000) throw new Error('Reduce the active rule and skill text to 32,000 characters.');
    return active;
}

class AssistantConfig {
    constructor(profileFile) {
        this.profileFile = profileFile;
        this.pending = Promise.resolve();
    }

    async list() {
        const filename = await this.profileFile();
        try {
            if ((await fs.stat(filename)).size > maxStore) throw new Error();
            const entries = JSON.parse(await fs.readFile(filename, 'utf8'));
            if (!Array.isArray(entries) || entries.length > maxEntries) throw new Error();
            const ids = new Set();
            return entries.map(entry => {
                if (typeof entry?.id !== 'string' || !idPattern.test(entry.id) || ids.has(entry.id)) throw new Error();
                ids.add(entry.id);
                return { id: entry.id, ...normalizeEntry(entry) };
            });
        } catch (error) {
            if (error.code === 'ENOENT') return [];
            throw new Error('The assistant settings file could not be read.');
        }
    }

    save(draft) {
        return this.update(entries => {
            const value = normalizeEntry(draft);
            if (draft.id && !entries.some(entry => entry.id === draft.id && entry.type === value.type)) {
                throw new Error('This setting was removed. Refresh settings and try again.');
            }
            if (entries.some(entry => entry.type === value.type && entry.id !== draft.id &&
                entry.name.toLowerCase() === value.name.toLowerCase() && entry.workspace === value.workspace)) {
                throw new Error('A setting with this name already exists in that scope.');
            }
            const id = draft.id || randomUUID();
            return [...entries.filter(entry => entry.id !== id), { id, ...value }];
        });
    }

    remove(id) {
        return this.update(entries => entries.filter(entry => entry.id !== id));
    }

    update(change) {
        const next = this.pending.then(async () => {
            const entries = change(await this.list());
            const content = JSON.stringify(entries, null, 2) + '\n';
            if (entries.length > maxEntries || Buffer.byteLength(content) > maxStore) throw new Error('The assistant settings library is full.');
            const file = await this.profileFile();
            const temp = file + '.' + randomUUID() + '.tmp';
            try {
                await fs.writeFile(temp, content, { flag: 'wx', mode: 0o600, flush: true });
                await fs.rename(temp, file);
            } catch {
                await fs.unlink(temp).catch(() => {});
                throw new Error('The assistant settings could not be saved.');
            }
            return entries;
        });
        this.pending = next.catch(() => {});
        return next;
    }
}

module.exports = { AssistantConfig, endpointUrl, resolveContext, inScope, boundedText };
