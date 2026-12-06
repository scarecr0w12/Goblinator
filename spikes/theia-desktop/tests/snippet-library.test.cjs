const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { SnippetLibrary, snippetLanguage } = require('../preview/snippet-library');
const { SnippetStore } = require('../preview/snippet-store');

test('persists raw code, edits favorites by identity, and rejects duplicate names per language', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-snippets-'));
    const file = path.join(directory, 'snippets.json');
    t.after(async () => {
        await fs.unlink(file);
        await fs.rmdir(directory);
    });
    const library = new SnippetLibrary(new SnippetStore(() => file));
    const code = 'local function Refresh()\r\n    return "$parent"\r\nend';
    const entry = await library.save({ name: ' Refresh ', code, language: snippetLanguage('Source.LUA') });
    const reopened = new SnippetLibrary(new SnippetStore(() => file));
    await reopened.refresh();
    assert.deepEqual(reopened.list(), [entry]);
    await assert.rejects(reopened.save({ name: 'REFRESH', code, language: 'lua' }), /already exists/);
    const edited = await reopened.save({ ...entry, favorite: true });
    assert.equal(edited.id, entry.id);
    await library.refresh();
    assert.deepEqual(library.list(), [{ ...entry, name: 'Refresh', favorite: true }]);
    await reopened.remove(edited.id);
    await library.refresh();
    assert.deepEqual(library.list(), []);
});
