const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFrameXml } = require('../preview/framexml');
const { actionTargets, addWidget, namedFrames, readHandler, writeAction } = require('../preview/authoring');

function apply(source, edits) {
    return edits.sort((a, b) => b.start - a.start).reduce(
        (current, edit) => current.slice(0, edit.start) + edit.newText + current.slice(edit.end), source);
}

test('starts with an empty document, then emits named FrameXML controls', () => {
    let source = '<Ui xmlns="http://www.blizzard.com/wow/ui/" />\r\n';
    const created = addWidget(source, readFrameXml(source).root, 'Frame', undefined, 'My Addon');
    source = apply(source, created.edits);
    assert.match(source, /<Frame name="AS_MyAddonFrame1"[^>]*parent="UIParent"/);
    const root = readFrameXml(source);
    const frame = root.frames[0].node;
    for (const kind of ['Button', 'EditBox']) {
        const model = readFrameXml(source);
        source = apply(source, addWidget(source, model.root, kind, model.frames[0].node, 'My Addon').edits);
    }
    assert.equal(frame.type, 'Frame');
    assert.deepEqual(readFrameXml(source).frames[0].children.map(child => child.type), ['Button', 'EditBox']);
    assert.equal(source.replaceAll('\r\n', '').includes('\n'), false);
    assert.match(source, /autoFocus="false"/);
});

test('appends within a self-closing Frames container and keeps source comments and prefixes', () => {
    const source = '<ui:Ui xmlns:ui="http://www.blizzard.com/wow/ui/">\n' +
        '  <ui:Frame name="Panel"><ui:Size x="210" y="120"/><!-- keep --><ui:Frames/></ui:Frame>\n</ui:Ui>';
    const model = readFrameXml(source);
    const result = apply(source, addWidget(source, model.root, 'Button', model.frames[0].node, 'Kit').edits);
    assert.match(result, /<!-- keep --><ui:Frames>/);
    assert.match(result, /<ui:Button name="AS_KitButton1"/);
    assert.equal(readFrameXml(result).frames[0].children.length, 1);
});

test('adds a visibility action and preserves additional lifecycle hooks', () => {
    const initial = '<Ui><Frame name="Panel"><Size x="200" y="100"/></Frame>' +
        '<Button name="Toggle"><Size x="80" y="30"/><Scripts><OnLoad function="ExistingLoad"/></Scripts></Button></Ui>';
    const getButton = source => readFrameXml(source).frames[1].node;
    const withToggle = apply(initial, writeAction(initial, getButton(initial), 'toggle', 'Panel'));
    assert.match(withToggle, /<OnLoad function="ExistingLoad"\/>/);
    assert.match(withToggle, /target:SetShown\(not target:IsShown\(\)\)/);
    assert.equal(readHandler(withToggle, getButton(withToggle)).target, 'Panel');
    const withHide = apply(withToggle, writeAction(withToggle, getButton(withToggle), 'hide', 'Panel'));
    assert.equal(readHandler(withHide, getButton(withHide)).action, 'hide');
    const custom = withHide.replace('target:Hide()', 'target:Hide()\n        print("My code")');
    assert.equal(readHandler(custom, getButton(custom)).custom, true);
    assert.deepEqual(writeAction(custom, getButton(custom), 'show', 'Panel'), []);
});

test('preserves pre-existing OnClick handlers and excludes ambiguous action targets', () => {
    const source = '<Ui><Frame name="Panel"><Size x="50" y="30"/></Frame>' +
        '<Frame name="Panel"><Size x="50" y="30"/></Frame>' +
        '<Button parentKey="Action"><Size x="60" y="20"/><Scripts><OnClick function="MyCode"/></Scripts></Button></Ui>';
    const { frames } = readFrameXml(source);
    assert.equal(namedFrames(frames).size, 0);
    assert.equal(readHandler(source, frames[2].node).custom, true);
    assert.deepEqual(writeAction(source, frames[2].node, 'show', 'Panel'), []);
});

test('clear actions target editable input controls and emit literal Lua', () => {
    const source = '<Ui><Frame name="Panel"><Size x="200" y="100"/></Frame>' +
        '<EditBox name="Entry"><Size x="80" y="20"/></EditBox>' +
        '<Button name="Clear"><Size x="50" y="20"/></Button></Ui>';
    const { frames } = readFrameXml(source);
    assert.deepEqual([...actionTargets('clear', namedFrames(frames)).keys()], ['Entry']);
    const result = apply(source, writeAction(source, frames[2].node, 'clear', 'Entry'));
    assert.match(result, /target:SetText\(""\)/);
    assert.equal(readHandler(result, readFrameXml(result).frames[2].node).action, 'clear');
});

test('quick text is a font layer, checkbox is a nested widget, and source ranges include closing tags', () => {
    let source = '<Ui><Frame name="Panel"><Size x="200" y="100"/></Frame></Ui>';
    const initial = readFrameXml(source);
    assert.equal(addWidget(source, initial.root, 'FontString', undefined, 'Kit'), undefined);
    source = apply(source, addWidget(source, initial.root, 'FontString', initial.frames[0].node, 'Kit').edits);
    const updated = readFrameXml(source);
    source = apply(source, addWidget(source, updated.root, 'CheckButton', updated.frames[0].node, 'Kit').edits);
    assert.match(source, /<Layers>\s*<Layer level="ARTWORK">\s*<FontString/);
    const children = readFrameXml(source).frames[0].children;
    assert.deepEqual(children.map(frame => frame.type), ['CheckButton', 'FontString']);
    assert.match(source.slice(children[0].node.start, children[0].node.closeEnd), /^<CheckButton[\s\S]+<\/CheckButton>$/);
});

test('writes explicit drop offsets relative to the canvas or enclosing frame', () => {
    let source = '<Ui><Frame name="Panel"><Size x="200" y="100"/></Frame></Ui>';
    let model = readFrameXml(source);
    const panel = model.frames[0].node;
    assert.equal(addWidget(source, model.root, 'Button', panel, 'Kit', { x: NaN, y: 5 }), undefined);
    source = apply(source, addWidget(source, model.root, 'FontString', panel, 'Kit', { x: 16, y: -24 }).edits);
    model = readFrameXml(source);
    source = apply(source, addWidget(source, model.root, 'Button', undefined, 'Kit', { x: 0, y: -32 }).edits);
    const [parent, button] = readFrameXml(source).frames;
    const { point, x, y } = parent.children[0].anchor;
    assert.deepEqual([point, x, y], ['TOPLEFT', 16, -24]);
    assert.deepEqual([button.anchor.point, button.anchor.x, button.anchor.y], ['TOPLEFT', 0, -32]);
});
