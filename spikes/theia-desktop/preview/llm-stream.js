const { createParser } = require('eventsource-parser');

const maxWireBytes = 2 * 1024 * 1024;
const maxEventBytes = 256 * 1024;

class IncompleteStream extends Error {
    constructor() {
        super('The model stream ended before the response was complete.');
    }
}

function openAiStream(onText) {
    const tools = new Map();
    let text = '';
    let reason;
    let sawChoice = false;
    return {
        consume(payload) {
            const choice = payload.choices?.find(item => (item.index ?? 0) === 0);
            if (!choice) return;
            sawChoice = true;
            reason = choice.finish_reason ?? reason;
            const { delta } = choice;
            if (typeof delta?.content === 'string') {
                text += delta.content;
                onText(delta.content);
            }
            for (const chunk of delta?.tool_calls ?? []) {
                const { index } = chunk;
                if (!Number.isInteger(index) || index < 0 || index >= 8) throw new Error();
                if (!tools.has(index)) tools.set(index, { id: '', type: 'function', function: { name: '', arguments: '' } });
                const tool = tools.get(index);
                if (typeof chunk.id === 'string') tool.id += chunk.id;
                if (typeof chunk.function?.name === 'string') tool.function.name += chunk.function.name;
                if (typeof chunk.function?.arguments === 'string') tool.function.arguments += chunk.function.arguments;
                if (chunk.type && chunk.type !== 'function') throw new Error();
            }
        },
        finish(done) {
            if (!sawChoice || (!done && !reason) || (tools.size && !reason)) throw new IncompleteStream();
            const toolCalls = [...tools.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
            return { choices: [{ finish_reason: reason, message: { content: text, tool_calls: toolCalls } }] };
        },
    };
}

function anthropicStream(onText) {
    const blocks = new Map();
    const argumentsByIndex = new Map();
    const pending = new Set();
    let reason;
    let emittedText = false;
    let stopped = false;
    return {
        consume(payload) {
            const { type, index, delta } = payload;
            if (type === 'content_block_start') {
                const block = payload.content_block;
                if (!Number.isInteger(index) || index < 0 || index >= 64 || blocks.has(index) || !block) throw new Error();
                blocks.set(index, { ...block });
                pending.add(index);
                if (block.type === 'text') {
                    if (emittedText) onText('\n');
                    emittedText = true;
                    if (block.text) onText(block.text);
                }
            } else if (type === 'content_block_delta') {
                const block = blocks.get(index);
                if (!pending.has(index) || !delta) throw new Error();
                if (block.type === 'text' && delta.type === 'text_delta' && typeof delta.text === 'string') {
                    block.text = (block.text ?? '') + delta.text;
                    onText(delta.text);
                } else if (block.type === 'tool_use' && delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
                    argumentsByIndex.set(index, (argumentsByIndex.get(index) ?? '') + delta.partial_json);
                } else if (block.type === 'thinking' && delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
                    block.thinking = (block.thinking ?? '') + delta.thinking;
                } else if (block.type === 'thinking' && delta.type === 'signature_delta' && typeof delta.signature === 'string') {
                    block.signature = (block.signature ?? '') + delta.signature;
                }
            } else if (type === 'content_block_stop') {
                if (!pending.delete(index)) throw new Error();
                const args = argumentsByIndex.get(index);
                if (args) blocks.get(index).input = JSON.parse(args);
            } else if (type === 'message_delta') {
                reason = delta?.stop_reason ?? reason;
            } else if (type === 'message_stop') {
                stopped = true;
                return true;
            }
            return false;
        },
        finish() {
            if (!stopped || pending.size) throw new IncompleteStream();
            return { stop_reason: reason, content: [...blocks.entries()].sort(([a], [b]) => a - b).map(([, block]) => block) };
        },
    };
}

async function readProviderStream(response, anthropic, onText = () => {}, signal) {
    const reader = response.body?.getReader();
    if (!reader) throw new IncompleteStream();
    const decoder = new TextDecoder();
    const state = anthropic ? anthropicStream(onText) : openAiStream(onText);
    let bytes = 0;
    let complete = false;
    const parser = createParser({
        maxBufferSize: maxEventBytes,
        onError: error => { if (error.type === 'max-buffer-size-exceeded') throw error; },
        onEvent: ({ data }) => {
            if (complete || !data.trim()) return;
            if (data.length > maxEventBytes) throw new Error();
            if (!anthropic && data.trim() === '[DONE]') {
                complete = true;
                return;
            }
            const event = JSON.parse(data);
            if (!event || typeof event !== 'object' || event.error || event.type === 'error') throw new Error();
            if (state.consume(event)) complete = true;
        },
    });
    try {
        while (!complete) {
            signal.throwIfAborted();
            const { value, done } = await reader.read();
            if (done) {
                parser.feed(decoder.decode());
                break;
            }
            bytes += value.byteLength;
            if (bytes > maxWireBytes) throw new Error();
            parser.feed(decoder.decode(value, { stream: true }));
        }
        signal.throwIfAborted();
        return state.finish(complete);
    } finally {
        await reader.cancel().catch(() => {});
    }
}

module.exports = { readProviderStream, IncompleteStream };
