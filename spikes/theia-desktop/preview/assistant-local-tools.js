const { createHash, randomUUID } = require('node:crypto');
const { parse } = require('luaparse');
const { readFrameXml } = require('./framexml');
const { targets, readToc, tocCandidates } = require('./toc');
const { bundledGuidance } = require('./assistant-bundled');
const { localTools } = require('./assistant-tool-catalog');
const { compareApi, lookupApi, sourceEvidence, targetProfiles } = require('./wow-api');
const { LuaPreviews } = require('./lua-preview-service');

const query = { type: 'string', minLength: 1, maxLength: 120 };
const schema = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const clientId = { type: 'string', enum: targets.map(target => target.id) };
const schemaForTarget = (properties, required, boundTarget) => boundTarget ? schema(properties, required)
    : schema({ targetId: clientId, ...properties }, ['targetId', ...required]);

function searchGuides(text, ids) {
    const terms = text.toLowerCase().match(/[a-z][a-z0-9_-]{1,}/g) ?? [];
    const matches = bundledGuidance.filter(entry => entry.type === 'skill' && (!ids || ids.includes(entry.id)))
        .map(({ name, description, text: instructions, links }) => ({ name, description, instructions, links,
            rank: terms.reduce((score, term) => score + (name.toLowerCase().includes(term) ? 4 : 0) +
                (description.toLowerCase().includes(term) ? 3 : 0) + (instructions.toLowerCase().includes(term) ? 1 : 0), 0) }))
        .filter(entry => entry.rank > 0).sort((a, b) => b.rank - a.rank).slice(0, 4);
    return { query: text, guides: matches.map(({ rank, ...guide }) => guide) };
}

function referenceTools(boundTarget) {
    const bound = (keys, required) => schemaForTarget(keys, required, boundTarget);
    const target = args => boundTarget ?? args.targetId;
    return {
        wow_target_profiles: tool('wow_target_profiles', schema(), () => ({ profiles: targetProfiles() })),
        wow_api_lookup: tool('wow_api_lookup', bound({ query }, ['query']), args => lookupApi({ targetId: target(args), query: args.query })),
        wow_api_compare: tool('wow_api_compare', bound({ query, otherTargetId: clientId }, ['query', 'otherTargetId']),
            args => compareApi({ ...args, targetId: target(args) })),
        wow_reference_search: tool('wow_reference_search', schema({ query }, ['query']), args => searchGuides(args.query)),
        wow_ui_lookup: tool('wow_ui_lookup', bound({ query }, ['query']), args => {
            const profile = targetProfiles().find(entry => entry.targetId === target(args));
            return { profile, ...searchGuides(args.query, ['builtin:framexml', 'builtin:input', 'builtin:settings']),
                schemaSource: `https://github.com/Gethe/wow-ui-source/blob/${profile.sourceCommit}/Interface/AddOns/Blizzard_SharedXML/UI.xsd`,
                note: 'Reference starting points. Template inheritance and loaded packages need inspection on this build.' };
        }),
    };
}

function tool(id, inputSchema, call) {
    const { label, description } = localTools[id];
    return { label, description, schema: inputSchema, call };
}

function projectContext(targetId, info, sharedFiles = []) {
    const target = targets.find(profile => profile.id === targetId);
    if (!target || typeof info?.name !== 'string' || !/^[^/\\:\x00-\x1f]{1,120}$/.test(info.name)) throw new Error('Open a local addon to share its project snapshot.');
    const { toc } = info;
    if (toc && (typeof toc.name !== 'string' || !tocCandidates(info.name, target).some(name => name.toLowerCase() === toc.name.toLowerCase()) ||
        typeof toc.content !== 'string' || toc.content.length > 64000 || !toc.content.isWellFormed())) throw new Error('The shared addon manifest is invalid.');
    const manifest = toc ? readToc(toc.content, target) : undefined;
    const files = new Map(sharedFiles.map(file => [file.path, file.content]));
    const revision = createHash('sha256').update(JSON.stringify([targetId, info.name, toc ?? null, sharedFiles])).digest('hex');
    return { target, name: info.name, revision, toc: toc?.name, manifest, files, sharedFiles };
}

function manifestSummary(context) {
    const { name, revision, toc, manifest, target, sharedFiles } = context;
    return { addon: name, revision, target: { id: target.id, label: target.label, build: target.build, interface: target.interface },
        toc: toc ?? null, sharedFiles: sharedFiles.map(file => file.path),
        ...(manifest && { declaredInterfaces: manifest.interfaces.slice(0, 20), allowed: manifest.allowed, order: manifest.files.slice(0, 80),
            dependencies: manifest.dependencies.slice(0, 20), unresolved: manifest.unresolved,
            savedVariables: manifest.metadata.savedvariables?.slice(0, 500),
            savedVariablesPerCharacter: manifest.metadata.savedvariablespercharacter?.slice(0, 500),
            limited: manifest.files.length > 80 || manifest.dependencies.length > 20 }) };
}

function validateProject(context) {
    const { manifest, target, sharedFiles, toc } = context;
    const diagnostics = [];
    const record = (path, code, message, line) => diagnostics.push({ path, code, message, ...(line ? { line } : {}) });
    if (!manifest) record(null, 'toc-missing', 'No matching TOC was shared.');
    else {
        if (!manifest.allowed) record(toc, 'target-excluded', 'The manifest excludes the selected game type.');
        if (!manifest.interfaces.includes(target.interface)) record(toc, 'interface-mismatch', 'The manifest does not declare the selected target Interface.');
        if (manifest.unresolved) record(toc, 'unresolved-toc', 'Some manifest directives could not be resolved.');
    }
    for (const { path, content } of sharedFiles) {
        if (/\.lua$/i.test(path)) {
            try { parse(content.replace(/^\uFEFF/, ''), { luaVersion: '5.1' }); }
            catch (error) { record(path, 'invalid-lua', error.message.slice(0, 300), error.line); }
        } else {
            const xml = readFrameXml(content);
            if (xml.root?.namespace !== 'http://www.blizzard.com/wow/ui/') record(path, 'invalid-framexml',
                xml.root ? 'Wrong WoW FrameXML namespace.' : xml.message);
        }
    }
    const { unresolved, commit, limited } = sourceEvidence(target.id, sharedFiles);
    return { revision: context.revision, diagnostics, apiEvidence: { commit, unresolved, limited },
        scope: 'Manifest and selected Lua/FrameXML only. FrameXML schema, dependencies, and real-client behavior need separate verification.' };
}

function packagePreview(context) {
    const { manifest, files, name, revision } = context;
    const listed = manifest?.files ?? [];
    return { addon: name, revision, artifact: name + '.zip', toc: context.toc ?? null,
        tocOrder: listed.slice(0, 80), unverifiedEntries: listed.filter(path => !files.has(path)).slice(0, 80),
        requiredAddons: (manifest?.dependencies ?? []).slice(0, 20),
        diagnostics: validateProject(context).diagnostics,
        note: 'Plan only. Check package metadata, unshared files and assets, includes, licenses, and dependencies before packaging.' };
}

function readFileRange(context, { path, start = 1, end = start + 29 }) {
    if (!context.files.has(path)) return { error: 'That path is outside the selected source snapshot.' };
    const lines = context.files.get(path).split('\n');
    if (start > lines.length || end < start) return { error: 'Choose a valid line range.' };
    const endLine = Math.min(end, start + 79, lines.length);
    const text = lines.slice(start - 1, endLine).join('\n');
    return { path, revision: context.revision, start, end: endLine, totalLines: lines.length,
        truncated: text.length > 6500 || endLine < Math.min(end, lines.length), text: text.slice(0, 6500) };
}

async function previewStartup(context, { scenario }, signal) {
    const { manifest, files, target, name, revision } = context;
    if (!manifest?.allowed || !manifest.interfaces.includes(target.interface) || manifest.unresolved || manifest.dependencies.length || !manifest.files.length ||
        manifest.files.some(path => !files.has(path))) return { error: 'Select every source in the compatible self-contained TOC, or run Live View for an addon with dependencies or unshared files.' };
    const ordered = [...new Set(manifest.files)].map(path => ({ path, content: files.get(path) }));
    if (ordered.some(file => /\.xml$/i.test(file.path) && /<(?:[\w.-]+:)?(?:Include\b|Script\b[^>]*\bfile\s*=)/i.test(file.content))) {
        return { error: 'Use Live View to resolve additional XML source references.' };
    }
    const previews = new LuaPreviews();
    const stop = () => previews.dispose();
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    try {
        const result = await previews.start('live', randomUUID(), { addon: name, targetId: target.id, files: ordered,
            scenario, manifests: [{ name, metadata: manifest.metadata }] });
        return { revision, scenario, widgetCount: result.widgets.length,
            widgets: result.widgets.slice(0, 12).map(({ name, type }) => ({ name, type })), messages: result.messages,
            note: 'Offline simulator startup. Use Live View to inspect and interact with the full simulated UI.' };
    } finally {
        signal.removeEventListener('abort', stop);
        stop();
    }
}

function projectTools(context, signal) {
    const line = { type: 'integer', minimum: 1, maximum: 64001 };
    return {
        project_inspect: tool('project_inspect', schema(), () => manifestSummary(context)),
        project_read_files: tool('project_read_files', schema({ path: { type: 'string', maxLength: 260 }, start: line, end: line }, ['path']),
            args => readFileRange(context, args)),
        addon_validate: tool('addon_validate', schema(), () => validateProject(context)),
        addon_preview: tool('addon_preview', schema({ scenario: { enum: ['solo', 'guild'], description: 'Synthetic solo or guild-officer context.' } }, ['scenario']), args => previewStartup(context, args, signal)),
        addon_package_preview: tool('addon_package_preview', schema(), () => packagePreview(context)),
    };
}

module.exports = { referenceTools, projectContext, projectTools, searchGuides };
