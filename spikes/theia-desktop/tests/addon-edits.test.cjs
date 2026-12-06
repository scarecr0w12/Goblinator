const { test } = require('node:test');
const assert = require('node:assert/strict');
const { editContext, validateAddonEdits } = require('../preview/addon-edits');

const lua = 'local count = 1\r\nlocal label = "count"\r\nprint(label, count)\r\n';
const xml = '<Ui><Frame name="Test"><Size x="220" y="180"/></Frame></Ui>';
const sources = [{ path: 'Code/Main.lua', content: lua }, { path: 'Main.xml', content: xml }];
const change = (path, before, after) => ({ path, edits: [{ before, after }] });
const propose = (...files) => ({ summary: 'Updates the panel.', files });
const validate = (...files) => validateAddonEdits('forever', sources, propose(...files));

test('applies exact snippets while keeping the rest of each file for review', () => {
    const draft = validate(change('Main.xml', 'x="220"', 'x="400"'),
        change('Code/Main.lua', 'local count = 1\n', 'local count = 2\n'));
    assert.equal(draft.files[0].layout.frames[0].width, 400);
    assert.equal(draft.files[0].original, xml);
    assert.equal(draft.files[1].content, lua.replace('= 1', '= 2').replaceAll('\r\n', '\n'));
    assert.equal(draft.files[1].operations[0].start, 0);
});

test('rejects out-of-scope, duplicate, ambiguous, or overlapping proposals', () => {
    assert.throws(() => editContext('forever', [{ path: '../Main.lua', content: lua }]), /invalid/);
    assert.throws(() => validate(change('Other.lua', 'a', 'b')), /unselected/);
    assert.throws(() => validate(change('Code/Main.lua', 'count', 'other')), /exactly once/);
    assert.throws(() => validate(change('Code/Main.lua', 'missing', 'other')), /exactly once/);
    const first = change('Code/Main.lua', 'count = 1', 'count = 2');
    assert.throws(() => validate(first, first), /duplicate/);
    assert.throws(() => validate({ path: first.path, edits: [...first.edits, { before: '= 1', after: '= 3' }] }), /overlap/);
});

test('allows Lua-only edits and rejects invalid Lua or FrameXML before review', () => {
    assert.equal(validate(change('Code/Main.lua', 'count = 1', 'count = 2')).files.length, 1);
    assert.throws(() => validate(change('Code/Main.lua', 'local count = 1', 'local =')), /Lua syntax check/);
    assert.throws(() => validate(change('Main.xml', '</Ui>', '</Invalid>')), /FrameXML.*invalid/);
    assert.throws(() => validate(change('Main.xml', 'x="220"', 'x="220"')), /no changes/);
});
