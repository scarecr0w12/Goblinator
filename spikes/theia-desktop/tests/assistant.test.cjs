const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { mkdtemp, readFile, unlink, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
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
    assert.deepEqual(resolveContext(reopened, { ...current, agentId, skillIds }).map(item => item.type), ['agent', 'rule', 'skill']);
    assert.throws(() => resolveContext(reopened, { ...current, agentId, kind: 'draft' }), /this mode/);
    assert.throws(() => resolveContext(reopened, { ...current, skillIds, workspace: 'file:///other' }), /unavailable/);
    assert.deepEqual(resolveContext(reopened, { ...current, workspace: 'file:///other' }), []);
    await assert.rejects(config.save({ type: 'mcp', name: 'Invalid', transport: 'stdio', command: 'cmd' }), /absolute executable/);
    await config.remove(agentId);
    assert.equal((await config.list()).length, 4);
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
