const { randomUUID } = require('node:crypto');
const { mkdir } = require('node:fs/promises');
const { dirname } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { targets } = require('./toc');
const { chatTitleError } = require('./llm-protocol');

const pageSize = 24;
const maxReply = 256 * 1024;
const targetIds = new Set(targets.map(target => target.id));

function checkWorkspace(workspace) {
    if (typeof workspace !== 'string' || !workspace || workspace.length > 8192) {
        throw new Error('Invalid chat workspace.');
    }
}

function chatTitle(prompt) {
    const title = prompt.trim().replace(/\s+/gu, ' ');
    const letters = Array.from(title);
    return letters.length > 60 ? letters.slice(0, 59).join('') + '…' : title;
}

class AssistantChatStore {
    constructor(filename) {
        this.filename = filename;
    }

    database() {
        this.opening ??= this.open().catch(error => {
            this.opening = undefined;
            throw error;
        });
        return this.opening;
    }

    async open() {
        const file = await this.filename();
        await mkdir(dirname(file), { recursive: true });
        const db = new DatabaseSync(file);
        try {
            db.exec(`
                PRAGMA busy_timeout = 2000;
                PRAGMA journal_mode = WAL;
                PRAGMA foreign_keys = ON;
                CREATE TABLE IF NOT EXISTS chats (
                    id TEXT PRIMARY KEY, workspace TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
                    draft TEXT NOT NULL DEFAULT '', targetId TEXT NOT NULL DEFAULT '', updatedAt INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS chat_workspace ON chats (workspace, updatedAt DESC);
                CREATE TABLE IF NOT EXISTS active_chats (
                    workspace TEXT PRIMARY KEY, chatId TEXT NOT NULL REFERENCES chats(id)
                );
                CREATE TABLE IF NOT EXISTS chat_turns (
                    id INTEGER PRIMARY KEY, chatId TEXT NOT NULL REFERENCES chats(id),
                    requestId TEXT NOT NULL UNIQUE, prompt TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '',
                    complete INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS chat_turn_order ON chat_turns (chatId, id DESC);
            `);
            this.transaction(db, () => {
                const columns = new Set(db.prepare('PRAGMA table_info(chats)').all().map(column => column.name));
                if (!columns.has('pinned')) db.exec('ALTER TABLE chats ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1))');
                if (!columns.has('archived')) db.exec('ALTER TABLE chats ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))');
            });
            return db;
        } catch (error) {
            db.close();
            throw error;
        }
    }

    transaction(db, run) {
        db.exec('BEGIN IMMEDIATE');
        try {
            const result = run();
            db.exec('COMMIT');
            return result;
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    find(db, workspace, id) {
        const chat = db.prepare(`
            SELECT id, title, draft, targetId, updatedAt, archived FROM chats WHERE workspace = ? AND id = ?
        `).get(workspace, id);
        if (!chat) throw new Error('This chat is unavailable in the current workspace.');
        return chat;
    }

    turns(db, id, before = Number.MAX_SAFE_INTEGER) {
        const turns = db.prepare(`
            SELECT id, prompt, reply, complete FROM chat_turns WHERE chatId = ? AND id < ? ORDER BY id DESC LIMIT ?
        `).all(id, before, pageSize + 1);
        const hasMore = turns.length > pageSize;
        if (hasMore) turns.pop();
        return { turns: turns.reverse(), before: hasMore ? turns[0].id : null };
    }

    select(db, workspace, id) {
        db.prepare(`
            INSERT INTO active_chats (workspace, chatId) VALUES (?, ?)
            ON CONFLICT (workspace) DO UPDATE SET chatId = excluded.chatId
        `).run(workspace, id);
    }

    create(db, workspace) {
        const id = randomUUID();
        db.prepare('INSERT INTO chats (id, workspace, updatedAt) VALUES (?, ?, ?)').run(id, workspace, Date.now());
        this.select(db, workspace, id);
        return id;
    }

    async openChat(workspace, id) {
        checkWorkspace(workspace);
        const db = await this.database();
        return this.transaction(db, () => {
            if (typeof id === 'string') {
                const chat = this.find(db, workspace, id);
                if (chat.archived) throw new Error('Restore this chat before opening it.');
                this.select(db, workspace, id);
                return { ...chat, ...this.turns(db, id) };
            }
            const active = id === null ? undefined
                : db.prepare('SELECT chatId FROM active_chats WHERE workspace = ?').get(workspace);
            const activeId = active?.chatId ?? this.create(db, workspace);
            return { ...this.find(db, workspace, activeId), ...this.turns(db, activeId) };
        });
    }

    async list(workspace, archived = false) {
        checkWorkspace(workspace);
        if (typeof archived !== 'boolean') throw new Error('Invalid chat history view.');
        const db = await this.database();
        return db.prepare(`
            SELECT id, title, substr(draft, 1, 240) AS draft, updatedAt, pinned FROM chats
            WHERE workspace = ? AND archived = ?
                AND (archived = 1 OR pinned = 1 OR title <> '' OR trim(draft) <> ''
                    OR id = (SELECT chatId FROM active_chats WHERE workspace = ?))
            ORDER BY CASE WHEN archived = 0 THEN pinned ELSE 0 END DESC, updatedAt DESC, rowid DESC
        `).all(workspace, Number(archived), workspace).map(chat => ({ ...chat, title: chat.title || chatTitle(chat.draft) || 'New chat' }));
    }

    async setPinned(workspace, id, pinned) {
        checkWorkspace(workspace);
        if (typeof pinned !== 'boolean') throw new Error('Invalid chat pin state.');
        const db = await this.database();
        const { changes } = db.prepare('UPDATE chats SET pinned = ? WHERE workspace = ? AND id = ? AND archived = 0')
            .run(Number(pinned), workspace, id);
        if (!changes) throw new Error('This active chat is unavailable in the current workspace.');
    }

    async setArchived(workspace, id, archived) {
        checkWorkspace(workspace);
        if (typeof archived !== 'boolean') throw new Error('Invalid chat archive state.');
        const db = await this.database();
        this.transaction(db, () => {
            this.find(db, workspace, id);
            db.prepare('UPDATE chats SET archived = ? WHERE workspace = ? AND id = ?').run(Number(archived), workspace, id);
            if (archived) this.replaceActive(db, workspace, id);
        });
    }

    replaceActive(db, workspace, id) {
        const active = db.prepare('DELETE FROM active_chats WHERE workspace = ? AND chatId = ?').run(workspace, id);
        if (active.changes) this.create(db, workspace);
    }

    async rename(workspace, id, title) {
        checkWorkspace(workspace);
        const error = chatTitleError(title);
        if (error) throw new Error(error);
        const db = await this.database();
        const trimmed = title.trim();
        const { changes } = db.prepare('UPDATE chats SET title = ? WHERE workspace = ? AND id = ?').run(trimmed, workspace, id);
        if (!changes) throw new Error('This chat is unavailable in the current workspace.');
        return trimmed;
    }

    async remove(workspace, id) {
        checkWorkspace(workspace);
        const db = await this.database();
        this.transaction(db, () => {
            this.find(db, workspace, id);
            this.replaceActive(db, workspace, id);
            db.prepare('DELETE FROM chat_turns WHERE chatId = ?').run(id);
            db.prepare('DELETE FROM chats WHERE workspace = ? AND id = ?').run(workspace, id);
        });
    }

    async earlier(workspace, id, before) {
        checkWorkspace(workspace);
        if (!Number.isSafeInteger(before) || before <= 0) throw new Error('Invalid chat history cursor.');
        const db = await this.database();
        this.find(db, workspace, id);
        return this.turns(db, id, before);
    }

    async saveDraft(workspace, id, draft, targetId) {
        checkWorkspace(workspace);
        if (typeof draft !== 'string' || draft.length > 8000 || !targetIds.has(targetId)) {
            throw new Error('Invalid chat draft.');
        }
        const db = await this.database();
        const { changes } = db.prepare(`
            UPDATE chats SET draft = ?, targetId = ?, updatedAt = ? WHERE workspace = ? AND id = ? AND archived = 0
        `).run(draft, targetId, Date.now(), workspace, id);
        if (!changes) throw new Error('This active chat is unavailable in the current workspace.');
    }

    async begin(workspace, id, requestId, prompt, targetId) {
        checkWorkspace(workspace);
        if (typeof requestId !== 'string' || !requestId || requestId.length > 80 ||
            typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000 || !targetIds.has(targetId)) {
            throw new Error('Invalid saved chat message.');
        }
        const db = await this.database();
        return this.transaction(db, () => {
            if (this.find(db, workspace, id).archived) throw new Error('Restore this chat before sending a message.');
            const history = db.prepare(`
                SELECT prompt, reply FROM chat_turns
                WHERE chatId = ? AND complete = 1 ORDER BY id DESC LIMIT 4
            `).all(id).reverse().map(turn => ({
                prompt: turn.prompt.trim().slice(0, 4000), reply: turn.reply.trim().slice(0, 4000),
            }));
            db.prepare('INSERT INTO chat_turns (chatId, requestId, prompt) VALUES (?, ?, ?)').run(id, requestId, prompt);
            db.prepare(`
                UPDATE chats SET title = CASE WHEN title = '' THEN ? ELSE title END,
                    draft = CASE WHEN draft = ? THEN '' ELSE draft END, targetId = ?, updatedAt = ? WHERE id = ?
            `).run(chatTitle(prompt), prompt, targetId, Date.now(), id);
            return { history, chat: this.find(db, workspace, id) };
        });
    }

    async saveReply(id, requestId, reply, complete) {
        const db = await this.database();
        db.prepare(`
            UPDATE chat_turns SET reply = ?, complete = ? WHERE chatId = ? AND requestId = ? AND complete = 0
        `).run(reply.slice(0, maxReply), Number(complete), id, requestId);
    }
}

module.exports = { AssistantChatStore, chatTitle };
