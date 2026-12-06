const snippetsPath = '/services/addon-studio/snippets';
const snippetLanguages = { lua: 'Lua', xml: 'FrameXML', toc: 'TOC', text: 'Text' };
const nameLimit = 80;
const codeLimit = 16000;

function snippetLanguage(path) {
    const extension = path.toLowerCase().split('.').at(-1);
    return ['lua', 'xml', 'toc'].includes(extension) ? extension : 'text';
}

class SnippetLibrary {
    constructor(service) {
        this.service = service;
        this.records = [];
        this.pending = Promise.resolve();
    }

    list() {
        return this.records;
    }

    refresh() {
        return this.run(async () => { this.records = await this.service.list(); });
    }

    save(draft) {
        return this.run(async () => {
            const { entry, records } = await this.service.save(draft);
            this.records = records;
            return entry;
        });
    }

    remove(id) {
        return this.run(async () => { this.records = await this.service.remove(id); });
    }

    run(task) {
        const next = this.pending.then(task);
        this.pending = next.catch(() => {});
        return next;
    }
}

module.exports = { snippetsPath, SnippetLibrary, snippetLanguage, snippetLanguages, nameLimit, codeLimit };
