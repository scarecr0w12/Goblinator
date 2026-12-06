const { test } = require('node:test');
const assert = require('node:assert/strict');
const { complete } = require('../preview/llm-service');
const { renderChatMarkdown } = require('../preview/chat-markdown');

const request = { kind: 'ask', targetId: 'forever', model: 'fixture', prompt: 'Explain a WoW event.',
    endpoint: 'http://127.0.0.1:13900/v1', key: 'fixture-provider-secret' };
const encoder = new TextEncoder();

function event(payload) {
    return 'data: ' + (payload === '[DONE]' ? payload : JSON.stringify(payload)) + '\r\n\r\n';
}

function choice(delta, reason = null) {
    return { choices: [{ index: 0, delta, finish_reason: reason }] };
}

function streamResponse(frames) {
    const stream = new ReadableStream({ start(controller) {
        for (const frame of frames) controller.enqueue(encoder.encode(event(frame)));
        controller.close();
    } });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

test('delivers deltas before completion and redacts a credential split across events and UTF-8 byte chunks', { timeout: 3000 }, async () => {
    let writer;
    const body = new ReadableStream({ start(controller) { writer = controller; } });
    const updates = [];
    let first;
    const firstText = new Promise(resolve => { first = resolve; });
    const reply = complete(request, async (_, options) => {
        assert.equal(JSON.parse(options.body).stream, true);
        const data = encoder.encode(event(choice({ content: 'Café: fixture-pro' })));
        const split = data.indexOf(0xc3) + 1;
        writer.enqueue(data.subarray(0, split));
        writer.enqueue(data.subarray(split));
        return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    }, { onProgress: update => { updates.push(update); first(update); } });
    assert.deepEqual(await firstText, { kind: 'text', delta: 'Café: ' });
    writer.enqueue(encoder.encode(event(choice({ content: 'vider-secret.' }))));
    writer.enqueue(encoder.encode(event(choice({}, 'stop')) + event('[DONE]')));
    writer.close();
    assert.equal((await reply).text, 'Café: [redacted].');
    assert.equal(updates.map(update => update.delta).join(''), 'Café: [redacted].');
});

test('reassembles OpenAI tool deltas and reports tool status before the follow-up stream', async () => {
    const updates = [];
    let rounds = 0;
    const reply = await complete({ ...request, apiTools: true }, async (_, options) => {
        const { messages } = JSON.parse(options.body);
        if (rounds++ === 0) return streamResponse([
            choice({ content: 'I will check.' }),
            choice({ tool_calls: [{ index: 0, id: 'call_stream_0', type: 'function', function: {
                name: 'wow_api_', arguments: '{"query":"ADDON_',
            } }] }),
            choice({ tool_calls: [{ index: 0, function: { name: 'lookup', arguments: 'LOADED"}' } }] }),
            choice({}, 'tool_calls'), '[DONE]',
        ]);
        assert.deepEqual(updates.map(update => update.state).filter(Boolean), ['running', 'completed']);
        assert.equal(messages.at(-2).tool_calls[0].function.arguments, '{"query":"ADDON_LOADED"}');
        assert.match(messages.at(-1).content, /containsBindings/);
        return streamResponse([choice({ content: 'It signals addon startup.' }), choice({}, 'stop'), '[DONE]']);
    }, { onProgress: event => updates.push(event) });
    assert.equal(reply.text, 'I will check.\n\nIt signals addon startup.');
    assert.equal(updates.filter(update => update.kind === 'text').map(update => update.delta).join(''), reply.text);
    assert.equal(rounds, 2);
});

test('Anthropic Messages streams reconstruct tool blocks and omit private thinking from the chat', async () => {
    const updates = [];
    let rounds = 0;
    const reply = await complete({ ...request, provider: 'anthropic', apiTools: true }, async (url, options) => {
        const data = JSON.parse(options.body);
        assert.equal(url.pathname, '/v1/messages');
        assert.equal(data.stream, true);
        if (rounds++ === 0) return streamResponse([
            { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'INTERNAL_THINKING' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'fixture-signature' } },
            { type: 'content_block_stop', index: 0 },
            { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_fixture', name: 'wow_api_lookup', input: {} } },
            { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"query":"Unit' } },
            { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'Health"}' } },
            { type: 'content_block_stop', index: 1 },
            { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' },
        ]);
        assert.deepEqual(data.messages.at(-2).content[1].input, { query: 'UnitHealth' });
        assert.equal(data.messages.at(-2).content[0].signature, 'fixture-signature');
        assert.match(data.messages.at(-1).content[0].content, /SecretReturns/);
        return streamResponse([
            { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Check the restrictions.' } },
            { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
            { type: 'message_stop' },
        ]);
    }, { onProgress: update => updates.push(update) });
    assert.equal(reply.text, 'Check the restrictions.');
    assert.doesNotMatch(JSON.stringify(updates), /INTERNAL_THINKING|fixture-signature/);
});

test('a truncated tool stream cannot execute tools or return a finished reply', async () => {
    const events = [];
    const incomplete = [choice({ content: 'Still working.' }), choice({ tool_calls: [{ index: 0, id: 'call_0',
        function: { name: 'wow_api_lookup', arguments: '{"query":"ADDON_LOADED"}' } }] })];
    await assert.rejects(complete({ ...request, apiTools: true }, async () => streamResponse(incomplete),
        { onProgress: update => events.push(update) }), /stream ended before/);
    assert.deepEqual(events, [{ kind: 'text', delta: 'Still working.' }]);
    await assert.rejects(complete({ ...request, apiTools: true }, async () => streamResponse([...incomplete, choice({}, 'length'), '[DONE]'])),
        /cut off a tool call/);
});

test('the connection can opt out of streaming and still accept a regular JSON response', async () => {
    const events = [];
    const reply = await complete({ ...request, stream: false }, async (_, options) => {
        assert.equal(JSON.parse(options.body).stream, false);
        return Response.json({ choices: [{ message: { content: 'JSON reply.' } }] });
    }, { onProgress: update => events.push(update) });
    assert.equal(reply.text, 'JSON reply.');
    assert.deepEqual(events, [{ kind: 'text', delta: 'JSON reply.' }]);
});

test('formats Markdown and highlights Lua and FrameXML while keeping model-provided HTML and URLs inert', () => {
    const html = renderChatMarkdown([
        '### API notes', '- **Ready**', '- [Source](https://example.com/source)', '',
        '```lua', 'local enabled = true', '```', '', '```framexml', '<Frame name="Panel"/>', '```', '',
        '<script>alert(1)</script>', '', '[local file](file:///secret)', '[bad](javascript:alert%281%29)', '![remote](https://example.com/image.png)',
    ].join('\n'));
    assert.match(html, /<h3>API notes<\/h3>.*<strong>Ready<\/strong>/s);
    assert.match(html, /href="https:\/\/example.com\/source" target="_blank" rel="noopener noreferrer"/);
    assert.match(html, /language-lua.*<span class="hljs-keyword">local<\/span>/s);
    assert.match(html, /language-framexml.*hljs-name">Frame/s);
    assert.match(html, /&lt;script&gt;/);
    assert.doesNotMatch(html, /<script|<img|href="(?:file:|javascript:)/i);
});
