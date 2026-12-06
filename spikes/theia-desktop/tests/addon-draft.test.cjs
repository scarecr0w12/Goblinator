const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { decodeDraft, draftOptions, validateDraft } = require('../preview/addon-draft');
const { publishAddon } = require('../preview/addon-publish');
const { readToc } = require('../preview/toc');

const model = {
    summary: 'Shows a checklist.',
    xml: '<Ui xmlns="http://www.blizzard.com/wow/ui/"><Frame name="QuestNotesPanel"><Size x="240" y="160"/></Frame></Ui>',
    lua: 'function QuestNotes_Load(self)\n    self:Show()\nend',
    savedVariables: ['QuestNotesDB', 'QuestNotesDB'],
};

test('produces a preview and deterministic files for the chosen client target', () => {
    const draft = validateDraft('QuestNotes', 'forever', decodeDraft(JSON.stringify(model)));
    assert.equal(draft.layout.frames[0].name, 'QuestNotesPanel');
    assert.deepEqual(draft.files.map(file => file.name), ['QuestNotes.lua', 'QuestNotes.xml', 'QuestNotes.toc']);
    const toc = readToc(draft.files[2].content, draft.target);
    assert.deepEqual(toc.interfaces, [16001]);
    assert.deepEqual(toc.files, ['QuestNotes.lua', 'QuestNotes.xml']);
    assert.equal(toc.title, 'QuestNotes');
    assert.match(draft.files[2].content, /## SavedVariables: QuestNotesDB\n/);
    assert.deepEqual(validateDraft('QuestNotes', 'forever', draft.source).files, draft.files);
});

test('rejects unsafe paths, foreign targets, malformed drafts and unresolved source files', () => {
    for (const name of ['../QuestNotes', 'Quest/Notes', 'CON', 'QuestNotes.']) {
        assert.throws(() => draftOptions(name, 'retail'), /folder name/);
    }
    assert.throws(() => draftOptions('QuestNotes', 'other'), /WoW target/);
    assert.throws(() => decodeDraft('unexpected text'), /unreadable proposal/);
    assert.throws(() => validateDraft('QuestNotes', 'retail', { ...model, path: 'elsewhere' }), /only an addon summary/);
    assert.throws(() => validateDraft('QuestNotes', 'retail', { ...model, lua: 'function invalid(' }), /syntax check failed/);
    assert.throws(() => validateDraft('QuestNotes', 'retail', { ...model, savedVariables: ['Bad\nfile.lua'] }), /invalid saved variable/);
    assert.throws(() => validateDraft('QuestNotes', 'retail', { ...model, xml: model.xml.replace('<Frame ', '<Frame text="Title" ') }),
        /FontString/);
    for (const xml of ['<Ui/>', '<!DOCTYPE Ui>' + model.xml, model.xml.replace('http://www.blizzard.com/wow/ui/', 'urn:foreign')]) {
        assert.throws(() => validateDraft('QuestNotes', 'retail', { ...model, xml }), /valid WoW FrameXML/);
    }
    for (const include of ['<Include file="../Other.xml"/>', '<Script file="Other.lua"/>']) {
        const xml = model.xml.replace('</Ui>', include + '</Ui>');
        assert.throws(() => validateDraft('QuestNotes', 'retail', { ...model, xml }), /additional source files/);
    }
});

test('approval writes only reviewed bytes, even when called concurrently', async t => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'addon-draft-test-'));
    t.after(() => fs.rm(folder, { recursive: true, force: true }));
    const request = { root: pathToFileURL(folder).href, name: 'QuestNotes', targetId: 'retail', source: model };
    const results = await Promise.allSettled([publishAddon(request), publishAddon(request)]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.match(results.find(result => result.status === 'rejected').reason.message, /already exists/);
    for (const file of validateDraft(request.name, request.targetId, model).files) {
        assert.equal(await fs.readFile(path.join(folder, request.name, file.name), 'utf8'), file.content);
    }

    const occupied = path.join(folder, 'Unrelated');
    await fs.mkdir(occupied);
    await fs.writeFile(path.join(occupied, 'keep.txt'), 'keep');
    await assert.rejects(publishAddon({ ...request, name: 'Unrelated' }), /already exists/);
    assert.deepEqual(await fs.readdir(occupied), ['keep.txt']);
    assert.equal(await fs.readFile(path.join(occupied, 'keep.txt'), 'utf8'), 'keep');
});

test('a failed write rolls back a partial creation and makes retry possible', async t => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'addon-draft-test-'));
    t.after(() => fs.rm(folder, { recursive: true, force: true }));
    const request = { root: pathToFileURL(folder).href, name: 'QuestNotes', targetId: 'retail', source: model };
    const disk = {
        ...fs,
        open(file, mode) {
            if (file.endsWith('.xml')) throw new Error('Injected write error');
            return fs.open(file, mode);
        },
    };
    await assert.rejects(publishAddon(request, disk), /rolled back/);
    assert.deepEqual(await fs.readdir(folder), []);
    await publishAddon(request);
    assert.deepEqual((await fs.readdir(path.join(folder, 'QuestNotes'))).sort(),
        ['QuestNotes.lua', 'QuestNotes.toc', 'QuestNotes.xml']);
});
