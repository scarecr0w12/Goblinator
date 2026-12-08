const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { mkdtemp, readFile, unlink, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { fixtureServer } = require('./fixtures/assistant-mcp.cjs');
const { AssistantConfig, resolveContext } = require('../preview/assistant-config');
const { inspectServer } = require('../preview/assistant-mcp');
const { complete } = require('../preview/llm-service');

const current = { endpoint: 'http://127.0.0.1:11434/v1', model: 'fixture', kind: 'ask', targetId: 'forever',
    workspace: 'file:///workspace', prompt: 'Check the fixture.', key: 'local-provider-secret' };

function openAi(content, tool_calls) {
    return new Response(JSON.stringify({ choices: [{ message: { content, tool_calls } }] }));
}

function functionCall(id, name, args) {
    return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

test('keeps saved keys in the credential store and binds them to the saved connection', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'studio-provider-'));
    const file = join(dir, 'assistant.json');
    t.after(async () => { await unlink(file); await rmdir(dir); });
    const passwords = new Map();
    const credentials = {
        read: async account => passwords.get(account),
        write: async (account, password) => passwords.set(account, password),
        remove: async account => passwords.delete(account),
    };
    const config = new AssistantConfig(async () => file, credentials);
    const [profile] = await config.save({ type: 'provider', name: 'Fixture', provider: 'compatible',
        endpoint: 'https://fixture.example/v1', model: 'test' });
    await config.saveProviderKey(profile.id, 'fixture-api-secret', profile);
    assert.doesNotMatch(await readFile(file, 'utf8'), /fixture-api-secret/);
    const reopened = new AssistantConfig(async () => file, credentials);
    assert.equal(await reopened.readProviderKey(profile.id, profile), 'fixture-api-secret');
    const changed = { ...profile, endpoint: 'https://other.example/v1' };
    await assert.rejects(reopened.saveProviderKey(profile.id, 'wrong-endpoint-key', changed), /saved provider changed/);
    await assert.rejects(reopened.readProviderKey(profile.id, changed), /saved provider changed/);
    await reopened.save(changed);
    assert.equal(await reopened.readProviderKey(profile.id, changed), '');
    await reopened.saveProviderKey(profile.id, 'updated-fixture-key', changed);
    await reopened.forgetProviderKey(profile.id);
    assert.equal(await reopened.readProviderKey(profile.id), '');
    await reopened.saveProviderKey(profile.id, 'temporary-fixture-key', changed);
    await reopened.remove(profile.id);
    assert.equal(passwords.size, 0);
});

test('persists assistant settings by scope, preserves concurrent saves, and keeps token fields out of the store', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'studio-assistant-'));
    const file = join(dir, 'assistant.json');
    t.after(async () => { await unlink(file).catch(() => {}); await rmdir(dir); });
    const config = new AssistantConfig(async () => file);
    await Promise.all([
        config.save({ type: 'provider', name: 'Local', provider: 'ollama', endpoint: current.endpoint, model: 'test', key: 'never-save-me' }),
        config.save({ type: 'rule', name: 'Rule', workspace: current.workspace, enabled: true, text: 'Use Lua 5.1.' }),
        config.save({ type: 'skill', name: 'Load events', workspace: current.workspace, text: 'Check the addon name.' }),
        config.save({ type: 'prompt', name: 'Review', text: 'Review the current code.' }),
        config.save({ type: 'agent', name: 'Reviewer', text: 'Report findings first.', mode: 'ask' }),
    ]);
    const reopened = await new AssistantConfig(async () => file).list();
    assert.equal(reopened.length, 5);
    assert.doesNotMatch(await readFile(file, 'utf8'), /never-save-me/);
    const agentId = reopened.find(item => item.type === 'agent').id;
    const skillIds = [reopened.find(item => item.type === 'skill').id];
    const guidance = resolveContext(reopened, { ...current, agentId, skillIds });
    assert.deepEqual(guidance.filter(item => !item.id.startsWith('builtin:')).map(item => item.type), ['agent', 'rule', 'skill']);
    assert.equal(guidance.filter(item => item.id.startsWith('builtin:')).length, 3);
    assert.throws(() => resolveContext(reopened, { ...current, agentId, kind: 'draft' }), /this mode/);
    assert.throws(() => resolveContext(reopened, { ...current, skillIds, workspace: 'file:///other' }), /unavailable/);
    assert.ok(resolveContext(reopened, { ...current, workspace: 'file:///other' }).every(item => item.id.startsWith('builtin:')));
    await assert.rejects(config.save({ type: 'mcp', name: 'Invalid', transport: 'stdio', command: 'cmd' }), /absolute executable/);
    await config.remove(agentId);
    assert.equal((await config.list()).length, 4);
});

test('uses bundled guidance and compares declarations across exact client builds', async () => {
    let turn = 0;
    const result = await complete({ ...current, agentId: 'addon-dev', skillIds: ['builtin:target'], localToolIds: ['wow_api_compare'] },
        async (_, options) => {
            const body = JSON.parse(options.body);
            assert.deepEqual(body.tools.map(tool => tool.function.name), ['wow_api_compare']);
            assert.match(body.messages[0].content, /Addon Developer.*Use target-specific evidence.*Target builds and compatibility/s);
            if (turn++ === 0) return openAi(null, [functionCall('compare', 'wow_api_compare', { query: 'UnitHealth', otherTargetId: 'era' })]);
            const comparison = JSON.parse(body.messages.at(-1).content);
            assert.equal(comparison.from.status, 'declared');
            assert.equal(comparison.to.status, 'declared');
            assert.equal(comparison.comparison, 'different-declared-contract');
            assert.match(comparison.to.sourceUrl, /4192ac60/);
            assert.equal(comparison.to.records[0].hasRestrictions, false);
            return openAi('Reviewed the evidence.');
        });
    assert.equal(result.trace[0].failed, false);
    assert.ok(result.context.some(item => item.name === 'Target builds and compatibility'));
});

test('operates on a shared manifest and selected buffers without opening arbitrary files', async () => {
    const request = { ...current, kind: 'edit', projectSnapshot: { name: 'Fixture', toc: {
        name: 'Fixture_Forever.toc', content: '## Interface: 16001\n## SavedVariables: FixtureDB\nInit.lua\n',
    } }, files: [{ path: 'Init.lua', content: 'print("synthetic startup")\n' }],
    localToolIds: ['project_inspect', 'project_read_files', 'addon_validate', 'addon_package_preview', 'addon_preview'] };
    let turn = 0;
    const result = await complete(request, async (_, options) => {
        const body = JSON.parse(options.body);
        if (turn++ === 0) return openAi(null, [functionCall('inspect', 'project_inspect', {}),
            functionCall('invalid', 'project_read_files', { path: '../Settings.lua' }),
            functionCall('read', 'project_read_files', { path: 'Init.lua', start: 1, end: 1 }),
            functionCall('validate', 'addon_validate', {}), functionCall('preview', 'addon_preview', { scenario: 'solo' }),
            functionCall('package', 'addon_package_preview', {})]);
        const [manifest, invalid, read, validation, preview, plan] = body.messages.slice(-6).map(message => JSON.parse(message.content));
        assert.deepEqual(manifest.order, ['Init.lua']);
        assert.equal(manifest.savedVariables, 'FixtureDB');
        assert.match(invalid.error, /outside the selected source/);
        assert.equal(read.text, 'print("synthetic startup")');
        assert.equal(read.revision, manifest.revision);
        assert.deepEqual(validation.diagnostics, []);
        assert.match(preview.messages.join('\n'), /synthetic startup/);
        assert.equal(plan.artifact, 'Fixture.zip');
        return openAi('{"summary":"Reviewed","files":[]}');
    });
    assert.deepEqual(result.trace.map(call => call.failed), [false, true, false, false, false, false]);
    await assert.rejects(complete({ ...request, mcpId: 'external' }, undefined, { entries: [{ type: 'mcp', id: 'external' }] }), /Choose local project tools/);
    await assert.rejects(complete({ ...request, projectSnapshot: { name: '../escape' } }), /Open a local addon/);
});

test('serves offline reference tools over real stdio MCP without an endpoint or credentials', async t => {
    const client = new Client({ name: 'goblinator-test', version: '1.0.0' });
    const transport = new StdioClientTransport({ command: process.execPath, args: [join(__dirname, '../preview/wow-mcp-server.cjs')] });
    t.after(() => client.close());
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 5);
    assert.equal(tools.find(tool => tool.name === 'wow_api_lookup').annotations.readOnlyHint, true);
    const invalid = await client.callTool({ name: 'wow_api_lookup', arguments: { query: 'UnitHealth' } });
    assert.equal(invalid.isError, true);
    const lookedUp = await client.callTool({ name: 'wow_api_lookup', arguments: { query: 'UnitHealth', targetId: 'forever' } });
    assert.match(lookedUp.structuredContent.records[0].sourceUrl, /d9c22e32/);
    const guides = await client.callTool({ name: 'wow_reference_search', arguments: { query: 'SavedVariables' } });
    assert.equal(guides.structuredContent.guides[0].name, 'Settings, SavedVariables and localization');
});

test('uses native Anthropic messages and tool results with text-only chat history', async () => {
    let turn = 0;
    const result = await complete({ ...current, provider: 'anthropic', apiTools: true,
        history: [{ prompt: 'Earlier prompt', reply: 'Earlier response' }] }, async (endpoint, options) => {
        const data = JSON.parse(options.body);
        assert.equal(endpoint.pathname, '/v1/messages');
        assert.equal(options.headers['x-api-key'], current.key);
        assert.equal(options.headers['anthropic-version'], '2023-06-01');
        assert.match(data.system, /1\.60\.1\.71139/);
        assert.deepEqual(data.messages.slice(0, 2), [{ role: 'user', content: 'Earlier prompt' }, { role: 'assistant', content: 'Earlier response' }]);
        if (turn++ === 0) {
            assert.equal(data.tools[0].name, 'wow_api_lookup');
            return new Response(JSON.stringify({ stop_reason: 'tool_use', content: [
                { type: 'tool_use', id: 'toolu_1', name: 'wow_api_lookup', input: { query: 'UnitHealth' } },
            ] }));
        }
        assert.equal(data.messages.at(-1).content[0].tool_use_id, 'toolu_1');
        assert.match(data.messages.at(-1).content[0].content, /SecretReturns.*d9c22e32/);
        return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Cited reply.' }] }));
    });
    assert.equal(result.text, 'Cited reply.');
    assert.equal(result.evidence.records[0].symbol, 'UnitHealth');
    assert.deepEqual(result.trace, [{ label: 'WoW API lookup', failed: false }]);
});

test('discovers and calls an explicitly authorized stdio MCP tool using the SDK', async () => {
    const entry = { type: 'mcp', id: 'stdio-fixture', name: 'Local fixture', transport: 'stdio', command: process.execPath,
        args: [join(__dirname, 'fixtures', 'assistant-mcp.cjs')], tools: ['fixture_lookup'] };
    const inspected = await inspectServer(entry);
    assert.deepEqual(inspected.tools.map(tool => tool.name), ['fixture_lookup', 'unapproved']);
    let turn = 0;
    const result = await complete({ ...current, mcpId: entry.id }, async (_, options) => {
        const body = JSON.parse(options.body);
        assert.deepEqual(body.tools.map(tool => tool.function.name), ['mcp_fixture_lookup']);
        if (turn++ === 0) return openAi(null, [functionCall('call_a', 'mcp_unapproved', {}),
            functionCall('call_b', 'mcp_fixture_lookup', { label: 5 }),
            functionCall('call_c', 'mcp_fixture_lookup', { label: 'Forever' })]);
        assert.match(body.messages.at(-3).content, /unavailable/);
        assert.match(body.messages.at(-2).content, /input schema/);
        assert.match(body.messages.at(-1).content, /Fixture result · Forever/);
        return openAi('Tool results received.');
    }, { entries: [entry] });
    assert.deepEqual(result.trace.map(call => call.failed), [true, true, false]);
});

test('repairs a malformed addon proposal using the original WoW MCP result without repeating the lookup', async () => {
    const entry = { type: 'mcp', id: 'wow-reference', name: 'WoW Reference', transport: 'stdio', command: process.execPath,
        args: [join(__dirname, '..', 'preview', 'wow-mcp-server.cjs')], tools: ['wow_api_lookup'] };
    const proposal = JSON.stringify({ summary: 'Forever addon', xml: '<Ui xmlns="http://www.blizzard.com/wow/ui/"/>',
        lua: 'local frame = CreateFrame("Frame")\nframe:RegisterEvent("ADDON_LOADED")' });
    const calls = [];
    const result = await complete({ ...current, kind: 'draft', name: 'WorkshopApiCheck', mcpId: entry.id }, async (_, options) => {
        const body = JSON.parse(options.body);
        calls.push(body);
        if (calls.length === 1) {
            assert.deepEqual(body.tools.map(tool => tool.function.name), ['mcp_wow_api_lookup']);
            return openAi(null, [functionCall('lookup', 'mcp_wow_api_lookup', { query: 'ADDON_LOADED', targetId: 'forever' })]);
        }
        assert.match(body.messages.at(-1).content, /ADDON_LOADED.*containsBindings/);
        if (calls.length === 2) return openAi('The MCP lookup succeeded. Here is your proposal:\n' + proposal);
        assert.equal(body.tools, undefined);
        assert.match(body.messages[0].content, /The lookup phase is finished/);
        assert.deepEqual(body.messages.map(message => message.role), ['system', 'user']);
        assert.deepEqual(JSON.parse(body.messages[1].content), {
            request: current.prompt,
            toolResults: [{ label: 'WoW Reference · wow_api_lookup', failed: false, result: JSON.parse(calls[1].messages.at(-1).content) }],
        });
        assert.doesNotMatch(options.body, /Here is your proposal|local-provider-secret/);
        return openAi(proposal);
    }, { entries: [entry] });
    assert.equal(calls.length, 3);
    assert.deepEqual(result.trace, [{ label: 'WoW Reference · wow_api_lookup', failed: false }]);
    assert.equal(result.text, proposal);
});

test('connects to a Streamable HTTP MCP server using its own authorization and forwards only allowed calls', async t => {
    const calls = [];
    const remote = createServer(async (request, response) => {
        if (request.headers.authorization !== 'Bearer remote-secret') { response.writeHead(401).end(); return; }
        const server = fixtureServer(call => calls.push(call));
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        response.on('close', () => server.close());
        await server.connect(transport);
        await transport.handleRequest(request, response);
    });
    await new Promise(resolve => remote.listen(0, '127.0.0.1', resolve));
    t.after(() => { remote.closeAllConnections(); return new Promise(resolve => remote.close(resolve)); });
    const entry = { type: 'mcp', id: 'http-fixture', name: 'HTTP fixture', transport: 'http',
        url: `http://127.0.0.1:${remote.address().port}/mcp`, tools: ['fixture_lookup'] };
    await assert.rejects(inspectServer(entry, 'wrong-token'), /Could not connect/);
    assert.equal((await inspectServer(entry, 'remote-secret')).tools.length, 2);
    let turn = 0;
    const result = await complete({ ...current, mcpId: entry.id, mcpKey: 'remote-secret' }, async (_, options) => {
        assert.equal(options.headers.Authorization, 'Bearer ' + current.key);
        assert.doesNotMatch(options.body, /remote-secret/);
        if (turn++ === 0) return openAi(null, [functionCall('remote_a', 'mcp_fixture_lookup', { label: 'Lookup' })]);
        assert.match(JSON.parse(options.body).messages.at(-1).content, /Fixture result · Lookup/);
        return openAi('Remote result received.');
    }, { entries: [entry] });
    assert.equal(result.trace[0].failed, false);
    assert.deepEqual(calls.map(call => call.arguments), [{ label: 'Lookup' }]);
});

test('requires tool opt-in and bounds repeated calls and cancellation', async () => {
    await assert.rejects(complete(current, async () => openAi(null, [functionCall('a', 'wow_api_lookup', { query: 'UnitHealth' })])), /disabled/);
    let turn = 0;
    await assert.rejects(complete({ ...current, apiTools: true }, async () =>
        openAi(null, [functionCall('call_' + turn++, 'wow_api_lookup', { query: 'ADDON_LOADED' })])), /tool limit/);
    assert.equal(turn, 5);
    const stop = new AbortController();
    const cancelled = complete(current, async (_, options) => {
        stop.abort();
        options.signal.throwIfAborted();
    }, { signal: stop.signal });
    await assert.rejects(cancelled, /request was stopped/);
});
