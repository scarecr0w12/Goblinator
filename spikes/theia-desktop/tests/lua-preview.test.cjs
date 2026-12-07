const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { LuaPreviews } = require('../preview/lua-preview-service');
const { layoutLuaWidgets } = require('../preview/lua-preview-layout');
const { LuaPreviewSources, relativeSource } = require('../preview/lua-preview-sources');
const URI = require('@theia/core/lib/common/uri').default;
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
    assert.deepEqual(button.clickSource, { key: 'Sample/Sample.lua', line: 15 });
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
    assert.deepEqual(run.clickSource, { key: 'Sample/Sample.lua', line: 1 });
    const firstClick = await previews.interact('proposal', token, { id: run.id, kind: 'click' });
    assert.equal(firstClick.widgets.find(widget => widget.name === 'Run').text, 'Updated LeftButton');
    const inline = first.widgets.find(widget => widget.name === 'Inline');
    assert.deepEqual(inline.clickSource, { key: 'Sample/UI.xml', line: 1 });
    const second = await previews.interact('proposal', token, { id: inline.id, kind: 'click' });
    assert.equal(second.widgets.find(widget => widget.name === 'Inline').text, 'LeftButton');
});

test('retains the first startup error after the circular output log rolls over', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const result = await previews.start('live', randomUUID(), request('error("setup failed")', [
        { path: 'Later.lua', content: 'for i = 1, 20 do print(i) end' },
    ]));
    assert.match(result.loadError, /Sample\/Sample.lua:1: setup failed/);
    assert.doesNotMatch(result.messages.join('\n'), /setup failed/);
});

test('loads synthetic player identity and links unsupported frame types to the addon caller', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const result = await previews.start('live', randomUUID(), { addon: 'Sample', targetId: 'forever', files: [
        { path: 'Libs/Identity.lua', content: 'local who, realm = UnitNameUnmodified("player")\n' +
            'assert(who == "Previewer" and realm == GetRealmName() and UnitNameUnmodified("target") == nil)\n' +
            'assert(GetCurrentRegion() == 1 and GetCurrentRegionName() == "US")' },
        { path: 'Libs/UI.lua', content: '-- startup\nlocal tip = CreateFrame("PlayerModel", "SharedModel")' },
    ] });
    assert.match(result.loadError, /^Sample\/Libs\/UI\.lua:2: Lua preview does not implement widget type PlayerModel$/);
});

test('raises a simulated dialog ahead of existing peers at its own frame level', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const result = await previews.start('live', randomUUID(), request([
        'local first = CreateFrame("Frame", "First", UIParent)',
        'first:SetSize(12,12)',
        'local second = CreateFrame("Frame", "Second", UIParent)',
        'second:SetSize(12,12)',
        'first:Raise()',
        'assert(first:GetFrameLevel() == second:GetFrameLevel())',
    ].join('\n')));
    assert.equal(result.loadError, undefined);
    assert.deepEqual(layoutLuaWidgets(result.widgets, 100, 100).map(frame => frame.name), ['Second', 'First']);
});

test('tracks click callback replacement and hooks across addons with the same Lua filename', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const token = randomUUID();
    const first = await previews.start('live', token, { addon: 'Panel', targetId: 'forever', files: [
        { addon: 'Shared', path: 'Core.lua', content: 'function SharedClick(self) self:SetText("shared") end' },
        { addon: 'Panel', path: 'Core.lua', content: [
            'local b = CreateFrame("Button", "ButtonToEdit", UIParent)',
            'b:SetScript("OnClick", function(self) self:SetScript("OnClick", SharedClick) end)',
            'local hook = CreateFrame("CheckButton", "HookOnly", UIParent)',
            'hook:HookScript("OnClick", SharedClick)',
        ].join('\n') },
    ] });
    const button = first.widgets.find(widget => widget.name === 'ButtonToEdit');
    assert.deepEqual(button.clickSource, { key: 'Panel/Core.lua', line: 2 });
    assert.deepEqual(first.widgets.find(widget => widget.name === 'HookOnly').clickSource, { key: 'Shared/Core.lua', line: 1 });
    const second = await previews.interact('live', token, { id: button.id, kind: 'click' });
    assert.deepEqual(second.widgets.find(widget => widget.id === button.id).clickSource, { key: 'Shared/Core.lua', line: 1 });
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

test('follows the selected manifest across siblings, excludes inactive sources, and locates dependency failures', async () => {
    const root = new URI('file:///workspace/Panel');
    const disk = new Map(Object.entries({
        '/workspace/Panel/Panel_Forever.toc': '## RequiredDeps: Core\n## OptionalDeps: Optional\nPanel.lua',
        '/workspace/Panel/Panel_Mainline.toc': 'Different.lua',
        '/workspace/Panel/Panel.lua': 'print("panel")',
        '/workspace/Panel/Different.lua': 'error("retail only")',
        '/workspace/Core/Core.toc': 'Core.lua',
        '/workspace/Core/Core.lua': 'print("core")',
    }));
    const checkPath = uri => {
        const path = uri.path.toString();
        if (disk.has(path)) return { isFile: true, size: disk.get(path).length };
        const children = [...disk.keys()].filter(key => key.startsWith(path + '/'))
            .map(key => ({ name: key.slice(path.length + 1), isFile: true }));
        if (!children.length) throw Error('Missing');
        return { isDirectory: true, name: uri.path.base, children };
    };
    const sources = new LuaPreviewSources({ read: uri => ({ value: disk.get(uri.path.toString()) }) },
        { getWorkspaceRootUri: () => root.parent }, new Map(), { checkPath });
    const project = () => sources.project(root, 'forever', new Map(), 'Different.lua');
    const result = await project();
    assert.deepEqual(result.files.map(file => file.path), ['Core.lua', 'Panel.lua']);
    assert.match(result.messages.join(' '), /Outside.*Different.lua/);
    disk.set('/workspace/Optional/Optional_Forever.toc', '## OptionalDeps: Panel\nOptional.lua');
    disk.set('/workspace/Optional/Optional.lua', 'print("optional")');
    assert.deepEqual((await project()).files.map(file => file.path), ['Core.lua', 'Optional.lua', 'Panel.lua']);
    disk.set('/workspace/Core/Core.toc', '## OptionalDeps: Optional\n## RequiredDeps: Third\nCore.lua');
    await assert.rejects(project, error => {
        assert.match(error.message, /Panel_Forever.toc:1 → Core\/Core.toc:2 requires Third/);
        assert.equal(error.location.uri.path.toString(), '/workspace/Core/Core.toc');
        assert.equal(error.location.line, 2);
        return true;
    });
    disk.set('/workspace/Core/Core.toc', '## RequiredDeps: Panel');
    await assert.rejects(project, /dependencies form a cycle/);
    disk.set('/workspace/Core/Core.toc', '## AllowLoadGameType: vanilla\n## ExcludeLoadGameType: tbc');
    await assert.rejects(project, error => error.location.line === 1 && /excludes this game type/.test(error.message));
});

test('reads a database record from manifest metadata and builds a game tooltip', async t => {
    const previews = new LuaPreviews();
    t.after(() => previews.dispose());
    const metadata = Object.fromEntries(Array.from({ length: 130 }, (_, i) => ['record-' + i, 'unused']));
    // This CBOR map contains a numeric key and an array under the string key x.
    const cbor = Buffer.from('a201636f6e65617882f501', 'hex');
    metadata.record = require('node:zlib').deflateSync(cbor).toString('base64');
    const source = request(`
        local codec = C_EncodingUtil
        local record = C_AddOns.GetAddOnMetadata("Data", "Record")
        local value = codec.DeserializeCBOR(codec.DecompressString(codec.DecodeBase64(record), 1))
        assert(value[1] == "one" and value.x[1] == true and value.x[2] == 1)
        local saved = codec.DeserializeCBOR(codec.SerializeCBOR(value))
        assert(saved[1] == "one" and saved.x[2] == 1)
        local tooltip = CreateFrame("GameTooltip", "SampleTooltip", UIParent, "GameTooltipTemplate")
        tooltip:SetOwner(UIParent, "ANCHOR_NONE")
        tooltip:SetText(value[1])
        tooltip:AddLine("details")
        assert(tooltip:GetOwner() == UIParent and tooltip:NumLines() == 2)
        tooltip:Show()
        assert(tooltip:IsShown())
        tooltip:Hide()
        assert(not tooltip:IsShown())
        print("database tooltip ready")
    `);
    source.manifests = [{ name: 'Data', metadata }, { name: 'Sample' }];
    const result = await previews.start('live', randomUUID(), source);
    assert.equal(result.loadError, undefined);
    assert.ok(result.messages.includes('database tooltip ready'));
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
