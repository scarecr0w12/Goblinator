const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { LuaPreviews } = require('../preview/lua-preview-service');
const { layoutLuaWidgets } = require('../preview/lua-preview-layout');
const { relativeSource } = require('../preview/lua-preview-sources');
const { validateDraft } = require('../preview/addon-draft');
const { decodeTga, texturePath } = require('../preview/wow-texture');

const frameCode = [
    'local name, addon = ...',
    'local event = CreateFrame("Frame")',
    'event:RegisterEvent("ADDON_LOADED")',
    'event:SetScript("OnEvent", function(_, _, loaded)',
    '  if loaded ~= name then return end',
    '  local frame = CreateFrame("Frame", "LuaPanel", UIParent)',
    '  frame:SetSize(200, 100)',
    '  frame:SetPoint("CENTER")',
    '  local text = frame:CreateFontString("LuaLabel")',
    '  text:SetPoint("TOP", 0, -12)',
    '  text:SetText("Ready")',
    '  local button = CreateFrame("Button", "LuaButton", frame)',
    '  button:SetPoint("TOP", text, "BOTTOM", 0, -6)',
    '  button:SetText("Update")',
    '  button:SetScript("OnClick", function(self, mouse)',
    '     text:SetText(mouse); self:Disable(); print("clicked")',
    '  end)',
    'end)',
].join('\n');

function request(lua, extra = []) {
    return { addon: 'Sample', targetId: 'retail', files: [{ path: 'Sample.lua', content: lua }, ...extra] };
}

test('runs Lua-created widgets and callbacks in a persistent isolated process', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const token = randomUUID();
    const source = request(frameCode + '\nassert(io == nil and os == nil and package == nil and require == nil and debug == nil and loadfile == nil and load == nil)');
    const first = await previews.start('live', token, source);
    const button = first.widgets.find(widget => widget.name === 'LuaButton');
    const layout = layoutLuaWidgets(first.widgets, 400, 300).find(frame => frame.name === 'LuaPanel');
    assert.equal(layout.anchor.x, 100);
    const [label, control] = layout.children;
    assert.equal(control.anchor.y, label.anchor.y - label.height - 6);
    assert.deepEqual(first.messages, []);
    const clicked = await previews.interact('live', token, { id: button.id, kind: 'click' });
    assert.equal(clicked.widgets.find(widget => widget.name === 'LuaLabel').text, 'LeftButton');
    assert.equal(clicked.widgets.find(widget => widget.name === 'LuaButton').enabled, false);
    assert.deepEqual(clicked.messages, ['clicked']);
    const reset = await previews.start('live', token, source);
    assert.equal(reset.widgets.find(widget => widget.name === 'LuaLabel').text, 'Ready');
});

test('runs named and inline XML handlers after loading the Lua file', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const token = randomUUID();
    const xml = '<Ui><Frame name="Panel"><Size x="180" y="100"/><Frames>' +
        '<Button name="Run"><Size x="80" y="24"/><Scripts><OnClick function="Update"/></Scripts></Button>' +
        '<Button name="Inline"><Size x="80" y="24"/><Scripts><OnClick><![CDATA[self:SetText(button)]]></OnClick></Scripts></Button>' +
        '</Frames></Frame></Ui>';
    const first = await previews.start('proposal', token,
        request('function Update(self, button) self:SetText("Updated " .. button) end', [{ path: 'UI.xml', content: xml }]));
    const run = first.widgets.find(widget => widget.name === 'Run');
    const firstClick = await previews.interact('proposal', token, { id: run.id, kind: 'click' });
    assert.equal(firstClick.widgets.find(widget => widget.name === 'Run').text, 'Updated LeftButton');
    const inline = first.widgets.find(widget => widget.name === 'Inline');
    const second = await previews.interact('proposal', token, { id: inline.id, kind: 'click' });
    assert.equal(second.widgets.find(widget => widget.name === 'Inline').text, 'LeftButton');
});

test('bounds Lua execution and allows a clean run after stopping', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const token = randomUUID();
    await assert.rejects(previews.start('live', token, request('while true do end')), /instruction budget|timed out/);
    const ready = await previews.start('live', token, request('print(GetBuildInfo())'));
    assert.match(ready.messages[0], /12\.1\.7.*120107/);
});

test('delivers text, checkbox, and slider interactions to Lua', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const token = randomUUID();
    const setup = [
        'local input = CreateFrame("EditBox", "Input", UIParent)',
        'input:SetScript("OnTextChanged", function(self, user) print(self:GetText(), user) end)',
        'input:SetScript("OnEnterPressed", function(self) self:SetText("") end)',
        'local toggle = CreateFrame("CheckButton", "Toggle", UIParent)',
        'toggle:SetScript("OnClick", function(self) print(self:GetChecked()) end)',
        'local slider = CreateFrame("Slider", "Slider", UIParent)',
        'slider:SetMinMaxValues(0, 10)',
        'slider:SetScript("OnValueChanged", function(self, value) print(value) end)',
    ].join('\n');
    const initial = await previews.start('live', token, request(setup));
    const byName = name => initial.widgets.find(widget => widget.name === name).id;
    const action = (name, kind, value) => previews.interact('live', token, { id: byName(name), kind, value });
    const results = await action('Input', 'text', 'try it');
    assert.equal(results.messages.at(-1), 'try it true');
    assert.equal((await action('Input', 'enter')).widgets[0].text, '');
    assert.equal((await action('Toggle', 'click')).widgets[1].checked, true);
    const slider = await action('Slider', 'value', 22);
    assert.equal(slider.widgets[2].value, 10);
    assert.equal(slider.messages.at(-1), '10');
});

test('keeps project dependency paths inside the addon and permits Lua-only UI drafts', () => {
    assert.equal(relativeSource('UI/panel.xml', '..\\Shared.lua'), 'Shared.lua');
    assert.equal(relativeSource('UI/panel.xml', '../../Other.lua'), undefined);
    assert.equal(relativeSource('', 'C:\\other.lua'), undefined);
    const draft = validateDraft('Sample', 'retail', {
        summary: 'Lua UI', xml: '<Ui xmlns="http://www.blizzard.com/wow/ui/" />', lua: frameCode,
    });
    assert.deepEqual(draft.layout.frames, []);
});

test('loads a required addon first and opens the project through its slash handler', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const token = randomUUID();
    const initial = await previews.start('live', token, {
        addon: 'Sample', targetId: 'forever', scenario: 'guild',
        manifests: [{ name: 'Required', metadata: { 'x-sample-api': '2' } }, { name: 'Sample' }],
        files: [
            { addon: 'Required', path: 'Core.lua', content: `
                local name, namespace = ...
                namespace.title = "Dependency ready"
                local frame = CreateFrame("Frame")
                frame:RegisterEvent("ADDON_LOADED")
                frame:SetScript("OnEvent", function(_, _, loaded)
                    if loaded == name then Required = namespace end
                end)` },
            { addon: 'Sample', path: 'Core.lua', content: `
                assert(C_AddOns.GetAddOnMetadata("Required", "X-Sample-API") == "2")
                assert(WOW_PROJECT_ID == 18 and WOW_PROJECT_ID == WOW_PROJECT_CAMELOT)
                assert(IsInGuild() and IsGuildLeader())
                SLASH_SAMPLE1 = "/sample"
                SlashCmdList.SAMPLE = function(argument)
                    local frame = CreateFrame("Frame", "ProjectPanel")
                    frame:SetText(securecallfunction(function() return Required.title .. " " .. argument end))
                end` },
        ],
    });
    assert.deepEqual(initial.messages, []);
    const opened = await previews.interact('live', token, { kind: 'command', value: '/sample open' });
    assert.equal(opened.widgets.find(widget => widget.name === 'ProjectPanel').text, 'Dependency ready open');
});

test('keeps a top-left label at its natural height when a right anchor sets its width', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const result = await previews.start('live', randomUUID(), request(`
        local parent = CreateFrame("Frame", "Panel")
        parent:SetPoint("TOPLEFT")
        parent:SetSize(200, 180)
        local label = parent:CreateFontString("Heading")
        label:SetPoint("TOPLEFT", 20, -15)
        label:SetPoint("RIGHT", parent, "RIGHT", -20, 0)
        label:SetFont("Interface/AddOns/Sample/Fonts/Title.ttf", 16)
        label:SetText("Heading")`));
    const [heading] = layoutLuaWidgets(result.widgets, 400, 300)[0].children;
    assert.deepEqual([heading.anchor.x, heading.anchor.y, heading.width, heading.height], [20, -15, 160, 20]);
    assert.equal(heading.font, 'Interface/AddOns/Sample/Fonts/Title.ttf');
});

test('decodes an addon TGA and scopes asset paths to the loaded addon', () => {
    const tga = new Uint8Array(22);
    tga.set([2], 2);
    tga.set([1, 0, 1, 0, 32, 32, 3, 2, 1, 128], 12);
    const result = decodeTga(tga);
    assert.deepEqual([result.width, result.height, ...result.data], [1, 1, 1, 2, 3, 128]);
    assert.equal(texturePath('Sample', 'Interface\\AddOns\\Sample\\Media\\Panel.tga'), 'Media/Panel.tga');
    assert.equal(texturePath('Sample', 'Interface/AddOns/Shared/Panel.tga'), undefined);
    assert.equal(texturePath('Sample', 'Interface/AddOns/Sample/../Shared/Panel.tga'), undefined);
});
