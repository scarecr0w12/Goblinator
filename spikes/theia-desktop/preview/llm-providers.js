const { endpointUrl } = require('./assistant-config');
const { providers } = require('./assistant-options');
const { readProviderStream, IncompleteStream } = require('./llm-stream');

const maxResponseBytes = 256 * 1024;

function normalizeEndpoint(value, provider = 'compatible') {
    if (!Object.hasOwn(providers, provider)) throw new Error('Choose a supported provider.');
    const endpoint = endpointUrl(value || providers[provider].endpoint);
    const suffix = provider === 'anthropic' ? '/messages' : '/chat/completions';
    const base = endpoint.pathname.replace(/\/+$/, '') || '/v1';
    endpoint.pathname = base.endsWith(suffix) ? base : base + suffix;
    return endpoint;
}

async function readJson(response) {
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxResponseBytes) throw new Error();
            text += decoder.decode(value, { stream: true });
        }
        return JSON.parse(text + decoder.decode());
    } finally {
        await reader.cancel().catch(() => {});
    }
}

function anthropicMessages(messages) {
    const history = [];
    for (const message of messages) {
        if (message.role === 'system') continue;
        if (message.role === 'tool') {
            const item = { type: 'tool_result', tool_use_id: message.tool_call_id, content: message.content };
            const last = history.at(-1);
            if (last?.role === 'user' && Array.isArray(last.content)) last.content.push(item);
            else history.push({ role: 'user', content: [item] });
        } else {
            history.push({ role: message.role, content: message.native ?? message.content });
        }
    }
    return history;
}

function openAiInput(messages) {
    return messages.map(({ native, ...message }) => message);
}

function decodeTurn(response, anthropic) {
    if (anthropic) {
        const blocks = Array.isArray(response.content) ? response.content : [];
        return {
            message: { role: 'assistant', native: blocks },
            text: blocks.filter(block => block.type === 'text').map(block => block.text).join('\n'),
            calls: blocks.filter(block => block.type === 'tool_use').map(block => ({
                id: block.id, name: block.name, args: JSON.stringify(block.input),
            })),
            truncated: response.stop_reason === 'max_tokens',
        };
    }
    const choice = response.choices?.[0];
    const content = choice?.message?.content;
    const calls = Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [];
    return {
        message: { role: 'assistant', content: typeof content === 'string' ? content : null, tool_calls: calls },
        text: content, truncated: choice?.finish_reason === 'length',
        calls: calls.map(call => ({ id: call?.id, name: call?.function?.name, args: call?.function?.arguments })),
    };
}

async function providerTurn({ endpoint, provider, model, key, tokenLimit, messages, tools, signal, stream = false, onText }, send) {
    const anthropic = provider === 'anthropic';
    const headers = { 'Content-Type': 'application/json' };
    if (stream) headers.Accept = 'text/event-stream, application/json';
    const data = { model };
    if (anthropic) {
        if (key) headers['x-api-key'] = key;
        headers['anthropic-version'] = '2023-06-01';
        const system = messages.find(message => message.role === 'system')?.content;
        Object.assign(data, { messages: anthropicMessages(messages), max_tokens: tokenLimit, ...(system && { system }) });
        if (stream) data.stream = true;
        if (tools.size) data.tools = [...tools].map(([name, tool]) => ({ name, description: tool.description, input_schema: tool.schema }));
    } else {
        if (key) headers.Authorization = 'Bearer ' + key;
        const budget = endpoint.hostname === 'api.openai.com' ? 'max_completion_tokens' : 'max_tokens';
        Object.assign(data, { messages: openAiInput(messages), stream, [budget]: tokenLimit });
        if (tools.size) data.tools = [...tools].map(([name, tool]) => ({ type: 'function', function: { name, description: tool.description, parameters: tool.schema } }));
    }
    let response;
    try {
        response = await send(endpoint, { method: 'POST', headers, redirect: 'error', signal, body: JSON.stringify(data) });
    } catch (error) {
        if (signal.aborted || error?.name === 'TimeoutError') throw signal.reason ?? error;
        throw new Error('Could not reach the model endpoint.');
    }
    if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error('The model endpoint returned HTTP ' + response.status + '. Check the provider, model, credentials, and enabled tools.');
    }
    let payload;
    const streamed = /^text\/event-stream(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '');
    try {
        payload = streamed ? await readProviderStream(response, anthropic, onText, signal) : await readJson(response);
    } catch (error) {
        if (signal.aborted || error?.name === 'TimeoutError') throw signal.reason ?? error;
        if (error instanceof IncompleteStream) throw error;
        throw new Error('The model endpoint returned an unreadable response.');
    }
    const turn = decodeTurn(payload ?? {}, anthropic);
    if (!streamed && typeof turn.text === 'string') onText?.(turn.text);
    return turn;
}

module.exports = { normalizeEndpoint, providerTurn };
