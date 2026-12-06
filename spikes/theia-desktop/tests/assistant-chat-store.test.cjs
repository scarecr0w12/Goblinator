const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { AssistantChatStore } = require('../preview/assistant-chat-store');

async function chatDatabase(t, seed) {
    const folder = await mkdtemp(join(tmpdir(), 'studio-chat-store-'));
    const filename = async () => join(folder, 'chats.sqlite');
    if (seed) {
        const db = new DatabaseSync(await filename());
        try { db.exec(seed); } finally { db.close(); }
    }
    const stores = [];
    t.after(async () => {
        for (const store of stores) (await store.database()).close();
        await rm(folder, { recursive: true, force: true });
    });
    return async () => {
        const store = new AssistantChatStore(filename);
        stores.push(store);
        await store.database();
        return store;
    };
}

const workspace = 'file:///addons/Forever';
const otherWorkspace = 'file:///addons/Another';
const target = 'forever';

test('restores the selected workspace chat, independent drafts, and interrupted replies across store instances', async t => {
    const openDatabase = await chatDatabase(t);
    const firstRun = await openDatabase();
    const first = await firstRun.openChat(workspace);
    await firstRun.saveDraft(workspace, first.id, 'My \n first question', target);
    await firstRun.begin(workspace, first.id, 'first', 'My \n first question', target);
    await firstRun.saveReply(first.id, 'first', '# First answer', true);
    const second = await firstRun.openChat(workspace, null);
    assert.notEqual(second.id, first.id);
    assert.deepEqual(second.turns, []);
    assert.deepEqual((await firstRun.begin(workspace, second.id, 'second', 'Question about events', target)).history, []);
    await firstRun.saveReply(second.id, 'second', '**Partial answer**', false);
    await firstRun.saveDraft(workspace, second.id, 'A different unsent question', target);
    await firstRun.openChat(workspace, first.id);
    await firstRun.saveDraft(workspace, first.id, 'Unsent follow-up', target);
    await firstRun.openChat(otherWorkspace);

    const reopened = await openDatabase();
    const active = await reopened.openChat(workspace);
    assert.equal(active.id, first.id);
    assert.equal(active.draft, 'Unsent follow-up');
    assert.equal(active.title, 'My first question');
    assert.equal(active.targetId, target);
    assert.equal(active.turns[0].reply, '# First answer');
    const choices = await reopened.list(workspace);
    assert.deepEqual(choices.map(chat => chat.id).sort(), [first.id, second.id].sort());
    const interrupted = await reopened.openChat(workspace, second.id);
    assert.equal(interrupted.draft, 'A different unsent question');
    assert.equal(interrupted.turns[0].reply, '**Partial answer**');
    assert.equal(interrupted.turns[0].complete, 0);
    await assert.rejects(reopened.openChat(otherWorkspace, second.id), /current workspace/);
    assert.equal((await reopened.list(otherWorkspace)).length, 1);
    assert.deepEqual((await reopened.begin(workspace, second.id, 'followup', 'Next question', target)).history, []);
});

test('pages the saved transcript and sends only the last four completed turns to a provider', async t => {
    const openDatabase = await chatDatabase(t);
    const store = await openDatabase();
    const chat = await store.openChat(workspace);
    for (let index = 1; index <= 28; index++) {
        const request = String(index);
        await store.begin(workspace, chat.id, request, 'Question ' + index, target);
        await store.saveReply(chat.id, request, 'Answer ' + index, index !== 27);
    }
    const latest = await store.openChat(workspace);
    assert.deepEqual(latest.turns.map(turn => turn.id), Array.from({ length: 24 }, (_, index) => index + 5));
    const earlier = await store.earlier(workspace, chat.id, latest.before);
    assert.deepEqual(earlier.turns.map(turn => turn.id), [1, 2, 3, 4]);
    assert.equal(earlier.before, null);
    const { history } = await store.begin(workspace, chat.id, '29', 'Continue', target);
    assert.deepEqual(history, [24, 25, 26, 28].map(index => ({ prompt: 'Question ' + index, reply: 'Answer ' + index })));
    await assert.rejects(store.begin(workspace, chat.id, '29', 'Duplicate', target), /UNIQUE/);
    assert.equal((await store.openChat(workspace)).turns.at(-1).prompt, 'Continue');
});

test('renames within a workspace and preserves the custom title, transcript, and draft', async t => {
    const openDatabase = await chatDatabase(t);
    const store = await openDatabase();
    const chat = await store.openChat(workspace);
    await assert.rejects(store.rename(otherWorkspace, chat.id, 'Wrong workspace'), /current workspace/);
    await assert.rejects(store.rename(workspace, chat.id, '  '), /Enter a chat title/);
    await assert.rejects(store.rename(workspace, chat.id, 'x'.repeat(121)), /120 characters/);
    await store.rename(workspace, chat.id, '  Forever widget review  ');
    await store.begin(workspace, chat.id, 'first-turn', 'Review the widget', target);
    await store.saveReply(chat.id, 'first-turn', 'Check its FrameXML', true);
    await store.saveDraft(workspace, chat.id, 'Unsent follow-up', target);

    const reopened = await openDatabase();
    const saved = await reopened.openChat(workspace);
    assert.equal(saved.title, 'Forever widget review');
    assert.equal(saved.draft, 'Unsent follow-up');
    assert.equal(saved.turns[0].reply, 'Check its FrameXML');
    assert.equal((await reopened.list(workspace))[0].title, saved.title);
});

test('deletes a chat and its turns without disturbing other chats, and replaces a deleted active chat', async t => {
    const openDatabase = await chatDatabase(t);
    const store = await openDatabase();
    const first = await store.openChat(workspace);
    await store.begin(workspace, first.id, 'first-turn', 'First question', target);
    await store.saveReply(first.id, 'first-turn', 'First answer', true);
    const second = await store.openChat(workspace, null);
    await store.saveDraft(workspace, second.id, 'Draft to remove', target);
    await assert.rejects(store.remove(otherWorkspace, first.id), /current workspace/);
    await store.remove(workspace, first.id);
    assert.equal((await store.openChat(workspace)).id, second.id);
    const db = await store.database();
    assert.equal(db.prepare('SELECT count(*) AS total FROM chat_turns WHERE chatId = ?').get(first.id).total, 0);
    await store.remove(workspace, second.id);

    const reopened = await openDatabase();
    const replacement = await reopened.openChat(workspace);
    assert.notEqual(replacement.id, second.id);
    assert.equal(replacement.draft, '');
    assert.deepEqual(replacement.turns, []);
    assert.deepEqual((await reopened.list(workspace)).map(chat => chat.id), [replacement.id]);
    await assert.rejects(reopened.openChat(workspace, second.id), /current workspace/);
});

test('upgrades the previous chat schema and keeps saved titles and drafts', async t => {
    const openDatabase = await chatDatabase(t, `
        CREATE TABLE chats (
            id TEXT PRIMARY KEY, workspace TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
            draft TEXT NOT NULL DEFAULT '', targetId TEXT NOT NULL DEFAULT '', updatedAt INTEGER NOT NULL
        );
        CREATE TABLE active_chats (workspace TEXT PRIMARY KEY, chatId TEXT NOT NULL REFERENCES chats(id));
        CREATE TABLE chat_turns (
            id INTEGER PRIMARY KEY, chatId TEXT NOT NULL REFERENCES chats(id),
            requestId TEXT NOT NULL UNIQUE, prompt TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '',
            complete INTEGER NOT NULL DEFAULT 0
        );
        INSERT INTO chats VALUES ('legacy', 'file:///addons/Forever', 'Saved before upgrade', 'Old draft', 'forever', 1);
        INSERT INTO active_chats VALUES ('file:///addons/Forever', 'legacy');
        INSERT INTO chat_turns VALUES (1, 'legacy', 'legacy-turn', 'Saved question', 'Saved answer', 1);
    `);
    const store = await openDatabase();
    const active = await store.openChat(workspace);
    assert.equal(active.id, 'legacy');
    assert.equal(active.targetId, target);
    assert.equal(active.turns[0].reply, 'Saved answer');
    const [legacy] = await store.list(workspace);
    assert.equal(legacy.pinned, 0);
    assert.equal(legacy.title, 'Saved before upgrade');
    assert.equal(legacy.draft, 'Old draft');
    assert.deepEqual(await store.list(workspace, true), []);
    await store.setPinned(workspace, legacy.id, true);
    assert.equal((await (await openDatabase()).list(workspace))[0].pinned, 1);
});

test('pins older chats, archives without losing conversation state, and restores the pin after reopening', async t => {
    const openDatabase = await chatDatabase(t);
    const store = await openDatabase();
    const older = await store.openChat(workspace);
    await store.begin(workspace, older.id, 'first-turn', 'First question', target);
    await store.saveReply(older.id, 'first-turn', 'First answer', true);
    await store.saveDraft(workspace, older.id, 'Unsent follow-up', target);
    const newer = await store.openChat(workspace, null);
    await store.saveDraft(workspace, newer.id, 'A more recent draft', 'retail');
    const activeIds = async () => (await store.list(workspace)).map(chat => chat.id);
    assert.deepEqual(await activeIds(), [newer.id, older.id]);
    await assert.rejects(store.setPinned(otherWorkspace, older.id, true), /current workspace/);
    await assert.rejects(store.setArchived(otherWorkspace, older.id, true), /current workspace/);
    await store.setPinned(workspace, older.id, true);
    assert.deepEqual(await activeIds(), [older.id, newer.id]);
    await store.setPinned(workspace, older.id, false);
    assert.deepEqual(await activeIds(), [newer.id, older.id]);
    await store.setPinned(workspace, older.id, true);
    await store.setArchived(workspace, older.id, true);
    assert.equal((await store.openChat(workspace)).id, newer.id);
    assert.deepEqual(await activeIds(), [newer.id]);
    await store.setArchived(workspace, newer.id, true);

    const reopened = await openDatabase();
    const replacement = await reopened.openChat(workspace);
    assert.deepEqual(replacement.turns, []);
    assert.equal(replacement.draft, '');
    assert.deepEqual((await reopened.list(workspace)).map(chat => chat.id), [replacement.id]);
    assert.deepEqual((await reopened.list(workspace, true)).map(chat => chat.id), [newer.id, older.id]);
    await assert.rejects(reopened.openChat(workspace, older.id), /Restore this chat/);
    await assert.rejects(reopened.begin(workspace, older.id, 'new-turn', 'Test', target), /Restore this chat/);
    await reopened.setArchived(workspace, older.id, false);
    assert.equal((await reopened.list(workspace))[0].id, older.id);
    assert.equal((await reopened.list(workspace))[0].pinned, 1);
    const restored = await reopened.openChat(workspace, older.id);
    assert.equal(restored.draft, 'Unsent follow-up');
    assert.equal(restored.targetId, target);
    assert.equal(restored.turns[0].reply, 'First answer');
});
