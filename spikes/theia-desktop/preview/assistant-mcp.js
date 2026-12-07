const { Client } = require('@modelcontextprotocol/sdk/client');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const Ajv = require('ajv');
const { endpointUrl } = require('./assistant-config');
const { referenceTools, projectTools } = require('./assistant-local-tools');
const { localTools } = require('./assistant-tool-catalog');
const { version } = require('./package.json');

const listLimit = 100;
const resultLimit = 12000;

function remoteAccessKey(value = '') {
    if (typeof value !== 'string' || value.length > 2048 || /[^\x20-\x7e]/.test(value)) throw new Error('Enter a single-line MCP access token.');
    return value.trim();
}

async function connect(server, accessKey, signal) {
    const token = remoteAccessKey(accessKey);
    const client = new Client({ name: 'goblinator', version });
    const transport = server.transport === 'stdio'
        ? new StdioClientTransport({ command: server.command, args: server.args, cwd: require('node:os').homedir(), stderr: 'ignore' })
        : new StreamableHTTPClientTransport(endpointUrl(server.url), {
            requestInit: { headers: token ? { Authorization: 'Bearer ' + token } : {} },
            fetch: (url, init) => fetch(url, {
                ...init, redirect: 'error', signal: AbortSignal.any([signal,
                    ...(init?.signal ? [init.signal] : []), ...(init?.method === 'DELETE' ? [AbortSignal.timeout(1500)] : [])]),
            }),
        });
    const options = { timeout: 10000, signal };
    const close = async () => {
        if (server.transport === 'http' && !signal.aborted && transport.sessionId) await transport.terminateSession().catch(() => {});
        await client.close().catch(() => {});
    };
    try {
        await client.connect(transport, options);
        const tools = [];
        let cursor;
        for (let page = 0; page < 4 && tools.length < listLimit; page++) {
            const result = await client.listTools(cursor ? { cursor } : undefined, options);
            tools.push(...result.tools.slice(0, listLimit - tools.length));
            cursor = result.nextCursor;
            if (!cursor) break;
        }
        return { client, tools, close, limited: !!cursor || tools.length === listLimit };
    } catch {
        await close();
        if (signal.aborted) throw signal.reason;
        throw new Error('Could not connect to the MCP server or list its tools. Check its settings and access token.');
    }
}

async function inspectServer(server, key, signal = AbortSignal.timeout(15000)) {
    const connection = await connect(server, key, signal);
    try {
        const tools = connection.tools.filter(tool => /^[A-Za-z0-9_.-]{1,96}$/.test(tool.name)).map(tool => ({
            name: tool.name, description: tool.description?.slice(0, 300) ?? '',
        }));
        return { tools, limited: connection.limited };
    } finally {
        await connection.close();
    }
}

async function sessionTools(request, server, signal, ids, project) {
    const tools = new Map();
    if (ids.some(id => localTools[id].project) && server) throw new Error('Choose local project tools or an external MCP server for this request.');
    const available = { ...referenceTools(request.targetId), ...(project && projectTools(project, signal)) };
    for (const id of ids) {
        if (!Object.hasOwn(available, id) || (localTools[id].files && !project?.files.size)) {
            throw new Error('Open the addon and select the source required by ' + localTools[id].label + '.');
        }
        tools.set(id, available[id]);
    }
    let connection;
    try {
        if (server) {
            if (!server.tools.length) throw new Error('Allow at least one tool in the MCP server settings.');
            connection = await connect(server, request.mcpKey, signal);
            for (const tool of connection.tools) {
                if (!server.tools.includes(tool.name)) continue;
                if (JSON.stringify(tool.inputSchema).length > 12000) continue;
                const name = 'mcp_' + tool.name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
                if (tools.has(name)) throw new Error('Two allowed MCP tools use equivalent provider names. Adjust the allowlist.');
                tools.set(name, {
                    label: server.name + ' · ' + tool.name, description: (tool.description ?? tool.name).slice(0, 600),
                    schema: tool.inputSchema,
                    call: async args => {
                        const result = await connection.client.callTool({ name: tool.name, arguments: args }, undefined, { timeout: 12000, signal });
                        return result.structuredContent ?? {
                            isError: result.isError === true,
                            text: result.content?.filter(item => item.type === 'text').map(item => item.text.slice(0, resultLimit)).slice(0, 6) ?? [],
                        };
                    },
                });
            }
            if (![...tools.keys()].some(name => name.startsWith('mcp_'))) throw new Error('The MCP server did not list any allowed tools.');
        }
        const validator = new Ajv({ strict: false, validateFormats: false });
        for (const tool of tools.values()) {
            try { tool.validate = validator.compile(tool.schema); }
            catch { throw new Error('An enabled tool has an unsupported input schema.'); }
        }
        return { tools, close: () => connection?.close() };
    } catch (error) {
        await connection?.close();
        throw error;
    }
}

async function runTool(tool, args, secrets) {
    try {
        if (!tool) return '{"error":"Tool is unavailable for this request."}';
        const input = args.length <= 8000 && JSON.parse(args);
        if (!input || typeof input !== 'object' || Array.isArray(input) || !tool.validate(input)) {
            return '{"error":"Arguments did not match the tool input schema."}';
        }
        if (secrets.some(secret => JSON.stringify(input).includes(secret))) return '{"error":"Tool arguments contained a session credential."}';
        let result = JSON.stringify(await tool.call(input));
        for (const secret of secrets.filter(Boolean)) result = result.replaceAll(secret, '[redacted]');
        return result.length <= resultLimit ? result : JSON.stringify({ truncated: true, result: result.slice(0, resultLimit) });
    } catch {
        return '{"error":"The tool could not complete this request."}';
    }
}

module.exports = { inspectServer, sessionTools, runTool };
