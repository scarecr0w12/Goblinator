const { languages } = require('@theia/monaco-editor-core');
const { points } = require('./framexml');
const { kinds } = require('./authoring');

const globals = {
    CreateFrame: 'CreateFrame(frameType, name, parent, template)',
    GetBuildInfo: 'GetBuildInfo()',
    GetLocale: 'GetLocale()',
    GetTime: 'GetTime()',
    InCombatLockdown: 'InCombatLockdown()',
    UnitName: 'UnitName(unit)',
    UnitGUID: 'UnitGUID(unit)',
    UnitExists: 'UnitExists(unit)',
    Mixin: 'Mixin(object, ...)',
    CreateFromMixins: 'CreateFromMixins(...)',
    print: 'print(...)',
};
const namespaces = {
    C_AddOns: ['GetAddOnMetadata', 'GetAddOnInfo', 'IsAddOnLoaded', 'LoadAddOn'],
    C_Timer: ['After', 'NewTimer', 'NewTicker'],
};
const widgetMethods = ['ClearAllPoints', 'CreateFontString', 'CreateTexture', 'GetPoint', 'GetSize', 'GetText',
    'HookScript', 'Hide', 'IsShown', 'RegisterEvent', 'RegisterUnitEvent', 'SetAllPoints', 'SetPoint', 'SetScript',
    'SetShown', 'SetSize', 'SetText', 'Show', 'UnregisterEvent'];
const events = ['ADDON_LOADED', 'PLAYER_LOGIN', 'PLAYER_ENTERING_WORLD', 'PLAYER_REGEN_DISABLED',
    'PLAYER_REGEN_ENABLED', 'UNIT_AURA', 'UNIT_HEALTH', 'PLAYER_TARGET_CHANGED', 'GUILD_ROSTER_UPDATE'];
const handlers = ['OnClick', 'OnEnter', 'OnEvent', 'OnHide', 'OnLeave', 'OnLoad', 'OnShow', 'OnSizeChanged', 'OnUpdate'];
const tags = ['Ui', ...Object.keys(kinds), 'Size', 'Anchors', 'Anchor', 'Frames', 'Layers', 'Layer', 'Scripts',
    'Include', 'Script', 'Texture', 'Slider', 'ScrollFrame', 'StatusBar', ...handlers];
const attributes = {
    Ui: ['xmlns'], Size: ['x', 'y'], Anchor: ['point', 'relativeTo', 'relativePoint', 'x', 'y'],
    Script: ['file'], Include: ['file'], Layer: ['level'],
};
const widgetAttributes = ['name', 'inherits', 'parent', 'parentKey', 'hidden', 'virtual', 'text'];
const tocFields = ['Interface', 'Title', 'Notes', 'Author', 'Version', 'SavedVariables', 'SavedVariablesPerCharacter',
    'Dependencies', 'OptionalDeps', 'LoadOnDemand', 'DefaultState', 'IconTexture'];

function registerLanguage(id, aliases, extensions, tokenizer) {
    if (languages.getLanguages().some(language => language.id === id)) return [];
    languages.register({ id, aliases, extensions });
    return [languages.setMonarchTokensProvider(id, { tokenizer })];
}

function registerAddonCompletions(library) {
    const keywords = ['and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'if', 'in',
        'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while'];
    const registrations = [
        ...registerLanguage('lua', ['Lua'], ['.lua'], {
            root: [
                [/--\[\[/, 'comment', '@comment'], [/--.*$/, 'comment'],
                [/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/, 'string'],
                [new RegExp('\\b(?:' + keywords.join('|') + ')\\b'), 'keyword'],
                [/\b\d+(?:\.\d+)?\b/, 'number'],
            ],
            comment: [[/\]\]/, 'comment', '@pop'], [/./, 'comment']],
        }),
        ...registerLanguage('addon-toc', ['WoW TOC'], ['.toc'], {
            root: [[/^\s*##\s*[^:]+:/, 'keyword'], [/^\s*#.*$/, 'comment']],
        }),
    ];
    const Kind = languages.CompletionItemKind;
    const textItems = (values, kind, detail) => values.map(label => ({ label, kind, insertText: label, detail }));
    const userItems = language => library.list().filter(snippet => snippet.language === language || snippet.language === 'text')
        .map(snippet => ({
            label: snippet.name, kind: Kind.Snippet, insertText: snippet.code,
            detail: snippet.favorite ? 'Favorite saved snippet' : 'Saved snippet', sortText: '0_' + snippet.name,
        }));

    function luaItems(before, lines, local) {
        if (/--/.test(before) && !/["']/.test(before)) return [];
        const argument = before.match(/\b(Register(?:Unit)?Event|SetScript|HookScript|CreateFrame)\(\s*["'][\w]*$/);
        if (argument) {
            const name = argument[1];
            const values = name === 'CreateFrame' ? tags.filter(tag => kinds[tag] && tag !== 'FontString')
                .concat(['Slider', 'ScrollFrame', 'StatusBar']) : name.endsWith('Event') ? events : handlers;
            return textItems(values, Kind.Value, 'WoW');
        }
        const namespace = before.match(/\b(\w+)\.\w*$/)?.[1];
        if (namespace) return textItems(namespaces[namespace] ?? [], Kind.Method, namespace);
        if (/\w:\w*$/.test(before)) return textItems(widgetMethods, Kind.Method, 'WoW widget');
        const symbols = new Map();
        for (const line of lines) {
            const name = line.match(/^\s*(?:local\s+)?function\s+([\w]+)\s*\(/)?.[1];
            const locals = line.match(/^\s*local\s+([\w, \t]+)\s*(?:=|$)/)?.[1];
            if (name) symbols.set(name, Kind.Function);
            for (const variable of locals?.split(',') ?? []) {
                const identifier = variable.trim();
                if (/^[A-Za-z_]\w*$/.test(identifier) && !symbols.has(identifier)) symbols.set(identifier, Kind.Variable);
            }
        }
        return [
            ...[...symbols].filter(([name]) => name !== local).map(([name, kind]) => ({
                label: name, kind, insertText: name, detail: 'Current file', sortText: '1_' + name,
            })),
            ...userItems('lua'),
            ...Object.entries(globals).map(([name, signature]) => ({
                label: name, kind: Kind.Function, insertText: name, detail: signature, sortText: '2_' + name,
            })),
            ...textItems(Object.keys(namespaces).concat(['UIParent', 'SlashCmdList']), Kind.Module, 'WoW'),
            {
                label: 'Register addon startup event', kind: Kind.Snippet, filterText: 'Register addon startup event',
                insertText: [
                    'local ${1:frame} = CreateFrame("Frame")',
                    '${1:frame}:RegisterEvent("ADDON_LOADED")',
                    '${1:frame}:SetScript("OnEvent", function(self, event, addonName)',
                    '\t$0',
                    'end)',
                ].join('\n'),
                insertTextRules: languages.CompletionItemInsertTextRule.InsertAsSnippet,
                detail: 'WoW starter snippet',
            },
        ];
    }

    function xmlItems(before, earlier) {
        const prefix = earlier + before;
        if (prefix.lastIndexOf('<![CDATA[') > prefix.lastIndexOf(']]>')) return luaItems(before, [], '');
        if (prefix.lastIndexOf('<!--') > prefix.lastIndexOf('-->')) return [];
        if (/<\/?(?:[\w.-]+:)?[\w.-]*$/.test(prefix)) return textItems(tags, Kind.Class, 'FrameXML element');
        const openTag = prefix.match(/<([\w:.-]+)\s+([^<>]*)$/);
        if (!openTag) return userItems('xml');
        const [, type, content] = openTag;
        const attribute = content.match(/\b(\w+)\s*=\s*["'][^"']*$/)?.[1];
        if (attribute === 'point' || attribute === 'relativePoint') return textItems(Object.keys(points), Kind.EnumMember, 'Anchor point');
        if (attribute === 'inherits') return textItems([...Object.values(kinds).map(kind => kind.template).filter(Boolean),
            'BackdropTemplate', 'GameFontNormal'], Kind.Value, 'WoW template');
        if (attribute) return [];
        const element = type.split(':').at(-1);
        const available = attributes[element] ?? (handlers.includes(element) ? ['function', 'method'] : widgetAttributes);
        return textItems(available.filter(name => !new RegExp('(?:^|\\s)' + name + '\\s*=').test(content)), Kind.Property, 'FrameXML attribute');
    }

    const tocItems = before => {
        if (before.trim() && !/^\s*##\s*[\w-]*$/.test(before)) return userItems('toc');
        return [...userItems('toc'), ...tocFields.map(name => ({
            label: name, kind: Kind.Property, detail: 'WoW TOC metadata',
            insertText: (/^\s*##\s*/.test(before) ? '' : '## ') + name + ': ',
        }))];
    };
    for (const [language, triggerCharacters, complete] of [
        ['lua', ['.', ':', '"', "'"], (model, position, before, local) => {
            const last = Math.min(position.lineNumber + 140, model.getLineCount());
            const lines = model.getValueInRange({ startLineNumber: Math.max(1, position.lineNumber - 750), startColumn: 1,
                endLineNumber: last, endColumn: model.getLineMaxColumn(last) }).slice(-90000).split('\n');
            return luaItems(before, lines, local);
        }],
        ['xml', ['<', ' ', '"', "'"], (model, position, before) => {
            const earlier = position.lineNumber > 1 ? model.getValueInRange({
                startLineNumber: Math.max(1, position.lineNumber - 140), startColumn: 1,
                endLineNumber: position.lineNumber, endColumn: 1,
            }).slice(-30000) : '';
            return xmlItems(before, earlier);
        }],
        ['addon-toc', ['#'], (_, __, before) => tocItems(before)],
    ]) {
        registrations.push(languages.registerCompletionItemProvider(language, {
            triggerCharacters,
            provideCompletionItems(model, position, context, token) {
                if (token.isCancellationRequested) return { suggestions: [] };
                const line = model.getLineContent(position.lineNumber);
                const before = line.slice(0, position.column - 1);
                const typed = before.match(/[\w-]*$/)[0];
                const rest = line.slice(position.column - 1).match(/^[\w-]*/)[0];
                const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber,
                    startColumn: position.column - typed.length, endColumn: position.column + rest.length };
                return { suggestions: complete(model, position, before, typed).map(item => ({ ...item, range })) };
            },
        }));
    }
    return registrations;
}

module.exports = { registerAddonCompletions };
