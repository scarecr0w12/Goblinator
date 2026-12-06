const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { snippetLanguages, nameLimit, codeLimit } = require('./snippet-library');

const maxStoreBytes = 2 * 1024 * 1024;

class SnippetStore {
    constructor(profileFile) {
        this.profileFile = profileFile;
        this.pending = Promise.resolve();
    }

    async list() {
        const filename = await this.profileFile();
        try {
            if ((await fs.stat(filename)).size > maxStoreBytes) throw new Error('Snippet library is too large.');
            const records = JSON.parse(await fs.readFile(filename, 'utf8'));
            if (!Array.isArray(records) || records.some(entry => typeof entry?.id !== 'string' ||
                typeof entry.name !== 'string' || typeof entry.code !== 'string' || !Object.hasOwn(snippetLanguages, entry.language))) {
                throw new Error('Invalid snippet library.');
            }
            return records;
        } catch (error) {
            if (error.code === 'ENOENT') return [];
            throw new Error('The local snippet library could not be read.');
        }
    }

    save(draft) {
        return this.update(async records => {
            const name = typeof draft?.name === 'string' ? draft.name.trim() : '';
            if (!name || typeof draft.code !== 'string' || !draft.code.trim()) throw new Error('Enter a name and a code block.');
            if (name.length > nameLimit || draft.code.length > codeLimit || !Object.hasOwn(snippetLanguages, draft.language)) {
                throw new Error('The snippet exceeds the name or code limit.');
            }
            if (draft.id !== undefined && !records.some(entry => entry.id === draft.id)) {
                throw new Error('This snippet has been deleted. Open the library again to refresh.');
            }
            if (records.some(entry => entry.id !== draft.id && entry.language === draft.language &&
                entry.name.toLowerCase() === name.toLowerCase())) {
                throw new Error('A snippet with this name already exists for that language.');
            }
            const entry = { id: draft.id ?? randomUUID(), name, language: draft.language, code: draft.code, favorite: !!draft.favorite };
            const updated = [...records.filter(item => item.id !== entry.id), entry];
            await this.write(updated);
            return { entry, records: updated };
        });
    }

    remove(id) {
        return this.update(async records => {
            const updated = records.filter(entry => entry.id !== id);
            if (updated.length !== records.length) await this.write(updated);
            return updated;
        });
    }

    update(change) {
        const next = this.pending.then(async () => change(await this.list()));
        this.pending = next.catch(() => {});
        return next;
    }

    async write(records) {
        const content = JSON.stringify(records, null, 2) + '\n';
        if (Buffer.byteLength(content) > maxStoreBytes) throw new Error('The local snippet library is full.');
        const filename = await this.profileFile();
        const temporary = filename + '.' + randomUUID() + '.tmp';
        try {
            await fs.writeFile(temporary, content, { flag: 'wx', mode: 0o600, flush: true });
            await fs.rename(temporary, filename);
        } catch {
            await fs.unlink(temporary).catch(() => {});
            throw new Error('The local snippet library could not be saved.');
        }
    }
}

module.exports = { SnippetStore };
