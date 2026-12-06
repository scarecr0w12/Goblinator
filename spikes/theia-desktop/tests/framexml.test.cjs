const { test } = require('node:test');
const assert = require('node:assert/strict');
const { moveAnchor, readFrameXml } = require('../preview/framexml');

function apply(source, edits) {
    return edits.sort((a, b) => b.start - a.start).reduce(
        (text, edit) => text.slice(0, edit.start) + edit.newText + text.slice(edit.end), source
    );
}

test('inserting offsets leaves comments, whitespace, and siblings intact', () => {
    const source = '<Ui xmlns="http://www.blizzard.com/wow/ui/">\r\n' +
        '<!-- <Anchor point="LEFT"/> 🌙 --> <Frame name="Outer"><Size x="220" y="112"/>' +
        '<Anchors><Anchor point="CENTER" /></Anchors><Frames><Button name="Inner"><Size x="42" y="24"/>' +
        '<Anchors><Anchor point="BOTTOMRIGHT" relativeTo="$parent"/></Anchors></Button></Frames></Frame></Ui>';
    const { frames } = readFrameXml(source);
    assert.equal(frames[0].children[0].name, 'Inner');
    assert.equal(frames[0].children[0].anchor.editable, true);
    assert.equal(apply(source, moveAnchor(source, frames[0].anchor, 30, -20)),
        source.replace('point="CENTER" />', 'point="CENTER" x="30" y="-20" />'));
});

test('editing a nested absolute Offset preserves quote style and untouched axes', () => {
    const source = "<Ui><Button><Size><AbsDimension x='40' y='20'/></Size>" +
        "<Anchors><Anchor point='TOP' note='> and &quot;'><Offset><AbsDimension x = '12.5' y='4'/></Offset></Anchor></Anchors></Button></Ui>";
    const { frames } = readFrameXml(source);
    assert.equal(apply(source, moveAnchor(source, frames[0].anchor, -7, 4)),
        source.replace("x = '12.5'", "x = '-7'"));
});

test('external, ambiguous and relative anchors stay read-only', () => {
    for (const anchor of [
        '<Anchor point="TOP" relativeTo="OtherFrame"/>',
        '<Anchor point="TOP" relativeKey="$parent.Foo"/>',
        '<Anchor point="TOP"/><Anchor point="BOTTOM"/>',
        '<Anchor point="TOP"><Offset><RelDimension x="0.1" y="0.2"/></Offset></Anchor>',
    ]) {
        const source = '<Ui><Frame><Size x="90" y="60"/><Anchors>' + anchor + '</Anchors></Frame></Ui>';
        const { frames } = readFrameXml(source);
        assert.equal(frames[0].anchor.editable, false);
        assert.deepEqual(moveAnchor(source, frames[0].anchor, 10, 10), []);
    }
});

test('broken XML and document types produce diagnostics instead of geometry', () => {
    assert.equal(readFrameXml('<Ui><Frame></Ui>').message, 'The XML is incomplete or invalid.');
    assert.equal(readFrameXml('<!DOCTYPE Ui><Ui/>').message, 'The XML is incomplete or invalid.');
});
