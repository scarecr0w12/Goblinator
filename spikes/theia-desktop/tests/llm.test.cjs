const { test } = require('node:test');
const assert = require('node:assert/strict');
const { complete, normalizeEndpoint } = require('../preview/llm-service');

const request = { endpoint: 'http://127.0.0.1:11434/v1', model: 'fixture', kind: 'ask', prompt: 'Review', key: 'fixture-secret', targetId: 'forever' };

function answer(text) {
    return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }));
}

test('normalizes compatible endpoints and rejects credentials in URLs and insecure remote protocols', () => {
    assert.equal(normalizeEndpoint('http://localhost:11434').href, 'http://localhost:11434/v1/chat/completions');
    assert.equal(normalizeEndpoint('https://provider.example/api/v1/chat/completions').pathname, '/api/v1/chat/completions');
    for (const endpoint of ['http://provider.example', 'file:///tmp/token', 'https://user:password@example.com',
        'https://provider.example/v1?key=secret']) {
        assert.throws(() => normalizeEndpoint(endpoint));
    }
});

test('uses the chosen model, attaches only explicit source, and does not follow redirects', async () => {
    const result = await complete({ ...request, source: '<Button />' }, async (url, options) => {
        assert.equal(url.pathname, '/v1/chat/completions');
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.Authorization, 'Bearer fixture-secret');
        const body = JSON.parse(options.body);
        assert.equal(body.model, 'fixture');
        assert.match(body.messages.at(-1).content, /<Button \/>/);
        return answer('Do not echo fixture-secret.');
    });
    assert.equal(result.text, 'Do not echo [redacted].');
});

test('connection tests send a short prompt and never attach source', async () => {
    await complete({ ...request, kind: 'test', source: '<private />' }, async (_, options) => {
        assert.deepEqual(JSON.parse(options.body).messages, [{ role: 'user', content: 'Reply with OK.' }]);
        return answer('OK');
    });
});

test('drafting sends the description and target contract without workspace context', async () => {
    const settings = { ...request, kind: 'draft', name: 'QuestNotes', targetId: 'forever', apiQuery: 'UnitHealth',
        source: '<private />', root: 'E:/private', prompt: 'Build a task checklist.' };
    const proposal = JSON.stringify({ summary: 'A checklist', xml: '<Ui xmlns="http://www.blizzard.com/wow/ui/"/>', lua: 'local ready = true' });
    const result = await complete(settings, async (_, options) => {
        const body = JSON.parse(options.body);
        assert.equal(body.messages.length, 2);
        assert.match(body.messages[0].content, /QuestNotes.*WoW Forever.*16001/);
        assert.match(body.messages[0].content, /UnitHealth.*SecretReturns.*d9c22e32cb240afb82bb2ecefbb78ef935333f59/);
        assert.equal(body.messages[1].content, 'Build a task checklist.');
        assert.doesNotMatch(options.body, /private|fixture-secret/);
        assert.equal(body.max_tokens, 6500);
        return answer(proposal);
    });
    assert.equal(result.text, proposal);
    assert.deepEqual(result.evidence.records.map(record => record.symbol), ['UnitHealth']);
    const cutOff = () => new Response(JSON.stringify({ choices: [{ finish_reason: 'length' }] }));
    await assert.rejects(complete(settings, cutOff), /cut off/);
});

test('edit requests provide only approved relative source paths and text', async () => {
    const files = [{ path: 'Code/Main.lua', content: 'local value = 1' }];
    await complete({ ...request, kind: 'edit', targetId: 'retail', files, root: 'E:/private', source: '<private />' }, async (_, options) => {
        const body = JSON.parse(options.body);
        assert.match(body.messages[0].content, /existing World of Warcraft addon for Retail/);
        assert.match(body.messages[0].content, /Retail build 12\.1\.7\.71238 .*978ef21c/);
        assert.doesNotMatch(body.messages[0].content, /d9c22e32|12\.1\.5\.70961/);
        assert.deepEqual(JSON.parse(body.messages[1].content), { request: request.prompt, files });
        assert.doesNotMatch(options.body, /private|fixture-secret/);
        return answer('{"summary":"Edit"}');
    });
    await assert.rejects(complete({ ...request, kind: 'edit', targetId: 'retail', files: [] }), /Choose between/);
});

test('grounds edit suggestions using only the selected Lua files for the selected build', async () => {
    const files = [{ path: 'Core.lua', content: 'local f = CreateFrame("Frame")\nf:RegisterEvent("ADDON_LOADED")' }];
    const result = await complete({ ...request, kind: 'edit', files }, async (_, options) => {
        const messages = JSON.parse(options.body).messages;
        assert.match(messages[0].content, /ADDON_LOADED\(addOnName: cstring, containsBindings: bool\)/);
        assert.deepEqual(JSON.parse(messages[1].content), { request: request.prompt, files });
        return answer('Edit');
    });
    assert.deepEqual(result.evidence.records[0].usage, { path: 'Core.lua', line: 2 });
});

test('rejects oversized payloads, times out cleanly, and keeps provider error bodies private', async () => {
    await assert.rejects(complete({ ...request, source: 'x'.repeat(20001) }), /Selected source/);
    await assert.rejects(complete(request, async () => new Response('fixture-secret', { status: 401 })), error =>
        error.message.includes('HTTP 401') && !error.message.includes('fixture-secret'));
    await assert.rejects(complete(request, async () => { throw new DOMException('secret', 'TimeoutError'); }), /timed out/);
});
