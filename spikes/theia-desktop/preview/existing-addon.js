const { UndoRedoGroup } = require('@theia/monaco-editor-core/esm/vs/platform/undoRedo/common/undoRedo.js');
const { findAddonFolder } = require('./addon-project-panel');
const { editContext, maxEditSource, normalizeSource, sourcePath } = require('./addon-edits');
const { readFrameXml } = require('./framexml');
const { targets, tocCandidates } = require('./toc');

const maxListed = 500;

class ExistingAddon {
    constructor(files, workspace, editors, models, target) {
        this.files = files;
        this.workspace = workspace;
        this.editors = editors;
        this.models = models;
        this.target = target;
    }

    async list() {
        const editor = this.editors.currentEditor?.editor;
        const active = editor && this.workspace.getWorkspaceRootUri(editor.uri) ? editor : undefined;
        const project = (active && await findAddonFolder(this.files, this.workspace, active)) ??
            await findAddonFolder(this.files, this.workspace);
        if (!project) throw new Error('Open a file inside an addon folder that contains its matching TOC.');
        await this.checkPath(project.folder);
        const pending = [project.stat];
        const entries = [];
        let inspected = 0;
        while (pending.length && inspected < maxListed) {
            const current = pending.shift();
            const directory = current.children ? current : await this.files.resolve(current.resource);
            for (const item of directory.children ?? []) {
                inspected++;
                if (!item.isSymbolicLink && !item.name.startsWith('.') && item.name !== 'node_modules') {
                    if (item.isDirectory) pending.push(item);
                    const path = project.folder.relative(item.resource)?.toString();
                    if (item.isFile && !item.isReadonly && sourcePath(path)) entries.push({ path, uri: item.resource });
                }
                if (inspected >= maxListed) break;
            }
        }
        const current = project.folder.relative(active?.uri ?? project.folder)?.toString();
        entries.sort((a, b) => Number(b.path === current) - Number(a.path === current) || a.path.localeCompare(b.path));
        return { folder: project.folder, name: project.stat.name, entries, current, limited: inspected >= maxListed };
    }

    async checkPath(uri) {
        const root = this.workspace.getWorkspaceRootUri(uri);
        if (!root || uri.scheme !== 'file') throw new Error('Open the addon inside a local workspace folder.');
        let resource = uri;
        let file;
        for (;;) {
            const stat = await this.files.resolve(resource, { resolveMetadata: true });
            if (stat.isSymbolicLink) throw new Error('Linked paths are unavailable in addon proposals.');
            file ??= stat;
            if (resource.isEqual(root)) return file;
            resource = resource.parent;
        }
    }

    async read(entry) {
        const stat = await this.checkPath(entry.uri);
        if (!stat.isFile || stat.isReadonly) throw new Error(entry.path + ' must be a writable local file.');
        if (stat.size > maxEditSource * 4) throw new Error(entry.path + ' exceeds the source size limit.');
        return (await this.files.read(entry.uri, { limits: { size: maxEditSource * 4 } })).value;
    }

    async capture(project, entries) {
        const targetId = this.target();
        const files = await Promise.all(entries.map(async entry => {
            const disk = await this.read(entry);
            const open = this.models.get(entry.uri.toString());
            return { ...entry, disk, content: normalizeSource(open?.getText() ?? disk) };
        }));
        const context = editContext(targetId, files);
        return { project, files, context };
    }

    async assistantManifest(targetId, existing) {
        const project = existing ?? await this.list();
        const target = targets.find(value => value.id === targetId);
        if (!target) throw new Error('Choose a WoW target for the shared project.');
        const stat = await this.checkPath(project.folder);
        const children = new Map((stat.children ?? []).filter(entry => entry.isFile).map(entry => [entry.name.toLowerCase(), entry]));
        const entry = tocCandidates(project.name, target).map(name => children.get(name.toLowerCase())).find(Boolean);
        if (!entry) return { name: project.name };
        await this.checkPath(entry.resource);
        const limit = 64000;
        const content = this.models.get(entry.resource.toString())?.getText() ??
            (await this.files.read(entry.resource, { limits: { size: limit * 4 } })).value;
        if (content.length > limit) throw new Error('The manifest exceeds the 64,000-character project tool limit.');
        return { name: project.name, toc: { name: entry.name, content } };
    }

    async currentLayout(snapshot) {
        const { project, files } = snapshot;
        // A local fallback for Lua-only edits. This content is kept out of model requests.
        const candidates = project.entries.filter(entry => /\.xml$/i.test(entry.path));
        for (const entry of candidates.slice(0, 3)) {
            try {
                const source = files.find(file => file.path === entry.path)?.content ??
                    this.models.get(entry.uri.toString())?.getText() ?? await this.read(entry);
                const data = readFrameXml(source);
                if (data.frames?.length) return { name: entry.path, data, changed: false };
            } catch {
                // Continue to the next FrameXML file if this one disappeared or cannot be read.
            }
        }
    }

    async approve(draft) {
        const { files: baseline } = draft.snapshot;
        const affected = draft.files.map(file => ({ ...file, baseline: baseline.find(entry => entry.path === file.name) }));
        const fail = file => { throw new Error(file.path + ' changed since generation. Generate a fresh proposal.'); };
        const checkDisk = async file => { if (await this.read(file) !== file.disk) fail(file); };
        await Promise.all(baseline.map(checkDisk));
        for (const file of affected) {
            file.widget = await this.editors.open(file.baseline.uri, { mode: 'open' });
        }
        await Promise.all(baseline.map(checkDisk));
        // Verify every editor before the first mutation. From here through apply there is no asynchronous work.
        for (const file of baseline) {
            const model = this.models.get(file.uri.toString());
            const content = model ? normalizeSource(model.getText()) : normalizeSource(file.disk);
            if (content !== file.content) fail(file);
        }
        const group = new UndoRedoGroup();
        const prepared = affected.map(file => this.prepare(file));
        const applied = [];
        try {
            for (const edit of prepared) {
                const { model, selections, operations } = edit;
                model.pushStackElement();
                model.pushEditOperations(selections, operations, () => selections, group);
                applied.push(model);
                model.pushStackElement();
            }
        } catch (error) {
            if (applied.length) await applied.at(-1).undo();
            throw error;
        }
    }

    prepare(file) {
        const editor = file.widget.editor;
        const control = editor.getControl?.();
        const model = editor.document?.textEditorModel;
        if (!model || editor.isReadonly) throw new Error(file.name + ' could not be opened for editing.');
        const position = offset => {
            const before = file.original.slice(0, offset);
            return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') };
        };
        const operations = file.operations.map(({ start, end, after }) => {
            const from = position(start);
            const to = position(end);
            return { range: { startLineNumber: from.line, startColumn: from.column, endLineNumber: to.line, endColumn: to.column }, text: after };
        });
        return { model, operations, selections: control?.getSelections() ?? [] };
    }
}

module.exports = { ExistingAddon };
