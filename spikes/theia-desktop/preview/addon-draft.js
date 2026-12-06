const { parse: parseLua } = require('luaparse');
const { readFrameXml } = require('./framexml');
const { targets } = require('./toc');

const frameXmlNamespace = 'http://www.blizzard.com/wow/ui/';
const maxSource = 64000;
const fields = ['summary', 'xml', 'lua', 'savedVariables'];

function draftOptions(name, targetId) {
    if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(name) ||
        /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(name)) {
        throw new Error('Use an addon folder name of up to 48 letters, digits, or underscores, starting with a letter.');
    }
    const target = targets.find(value => value.id === targetId);
    if (!target) throw new Error('Choose a WoW target.');
    return { name, target };
}

function draftInstruction({ name, target }) {
    return [
        'Build a standalone World of Warcraft addon named ' + name + ' for ' + target.label +
            ' build ' + target.build + ' (Interface ' + target.interface + ').',
        'Return one JSON object with summary (a short string), xml (the entire FrameXML document), lua (the entire Lua file), and optional savedVariables (an array of global Lua identifiers).',
        'The studio supplies the TOC and loads the Lua before the XML. Define uniquely prefixed Lua functions before XML script hooks refer to them, or register an ADDON_LOADED callback for setup after XML loads.',
        'Use Lua 5.1 syntax and APIs appropriate to the chosen client. Keep the addon self-contained and use the project name as a prefix for globals.',
        'Use a Ui root in the http://www.blizzard.com/wow/ui/ namespace. If the user requests Lua-built UI, an empty Ui root is allowed. Otherwise use FrameXML with literal Size x/y and an explicit anchor per widget.',
        'Use Frame, Button, CheckButton, EditBox, Slider, StatusBar, ScrollFrame and FontString as appropriate. Put nested controls in Frames and labels in Layers/Layer.',
        'Frame has no text attribute. Add a FontString label or set the template title in Lua.',
        'Prefer standard game templates. Use only the two provided source fields. Omit Include elements and Script file references. Supply no file paths, Markdown, or extra JSON keys.',
    ].join('\n');
}

function decodeDraft(text) {
    if (typeof text !== 'string') throw new Error('The model returned no proposal.');
    const input = text.trim();
    try {
        return JSON.parse(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i.exec(input)?.[1] ?? input);
    } catch {
        throw new Error('The model returned an unreadable proposal. Try a smaller addon description.');
    }
}

function field(value, label, limit) {
    if (typeof value !== 'string' || !value.trim() || value.length > limit || value.includes('\0')) {
        throw new Error('The proposal needs ' + label + ' within ' + limit + ' characters.');
    }
    return value.trim();
}

function checkMarkup(root) {
    const pending = [root];
    while (pending.length) {
        const node = pending.pop();
        if (node.type === 'Include' || (node.type === 'Script' && node.attrs.file !== undefined)) {
            throw new Error('The proposal references additional source files. Request a self-contained addon.');
        }
        if (node.type === 'Frame' && node.attrs.text !== undefined) {
            throw new Error('Frame titles need a FontString or template title. Request a revision without the Frame text attribute.');
        }
        for (const child of node.children) pending.push(child);
    }
}

function validateDraft(name, targetId, value) {
    const options = draftOptions(name, targetId);
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some(key => !fields.includes(key))) {
        throw new Error('The model must return only an addon summary, FrameXML, Lua, and optional saved variables.');
    }
    const summary = field(value.summary, 'a summary', 600);
    const xml = field(value.xml, 'FrameXML', maxSource) + '\n';
    const lua = field(value.lua, 'Lua source', maxSource) + '\n';
    const savedVariables = value.savedVariables ?? [];
    if (!Array.isArray(savedVariables) || savedVariables.length > 20 ||
        savedVariables.some(name => typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name))) {
        throw new Error('The proposal has invalid saved variable names.');
    }

    const layout = readFrameXml(xml);
    if (layout.root?.namespace !== frameXmlNamespace) {
        throw new Error('The proposal needs valid WoW FrameXML with a namespaced Ui root.');
    }
    checkMarkup(layout.root);
    try {
        if (!parseLua(lua, { luaVersion: '5.1' }).body.length) throw new Error('The Lua has no statements.');
    } catch (error) {
        throw new Error('The Lua syntax check failed. ' + error.message);
    }

    const variables = [...new Set(savedVariables)];
    const manifest = [
        '## Interface: ' + options.target.interface,
        '## Title: ' + name,
        '## Version: 0.1.0',
        ...(variables.length ? ['## SavedVariables: ' + variables.join(', ')] : []),
        '',
        name + '.lua',
        name + '.xml',
        '',
    ].join('\n');
    return {
        ...options, summary, layout,
        source: { summary, xml: xml.trimEnd(), lua: lua.trimEnd(), savedVariables: variables },
        files: [
            { name: name + '.lua', content: lua },
            { name: name + '.xml', content: xml },
            { name: name + '.toc', content: manifest },
        ],
    };
}

module.exports = { decodeDraft, draftInstruction, draftOptions, validateDraft };
