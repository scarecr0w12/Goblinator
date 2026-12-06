const { sourcePath } = require('./addon-edits');
const { findAddonFolder } = require('./addon-project-panel');
const { readFrameXml } = require('./framexml');
const { readToc, targets, tocCandidates } = require('./toc');
const { maxFiles, maxSource, maxTotal } = require('./lua-preview-limits');
const { decodeBlp, decodeTga, texturePath } = require('./wow-texture');

function relativeSource(parent, reference) {
    const value = reference.replaceAll('\\', '/').trim();
    if (value.startsWith('/') || value.includes(':')) return;
    const parts = parent ? parent.split('/').slice(0, -1) : [];
    for (const segment of value.split('/')) {
        if (!segment || segment === '.') continue;
        if (segment === '..') {
            if (!parts.length) return;
            parts.pop();
        } else parts.push(segment);
    }
    const result = parts.join('/');
    if (sourcePath(result)) return result;
}

function sourceReferences(content) {
    const model = readFrameXml(content);
    return (model.root?.children ?? [])
        .filter(child => (child.type === 'Script' || child.type === 'Include') && child.attrs.file)
        .map(child => child.attrs.file);
}

class LuaPreviewSources {
    constructor(fileService, workspace, models, existing) {
        this.files = fileService;
        this.workspace = workspace;
        this.models = models;
        this.existing = existing;
    }

    async live(editor, targetId) {
        if (!editor) throw new Error('Open a Lua, FrameXML, or TOC file to run a preview.');
        const name = editor.uri.path.base;
        const content = editor.document.getText();
        const inWorkspace = editor.uri.scheme === 'file' && this.workspace.getWorkspaceRootUri(editor.uri);
        const project = inWorkspace && await findAddonFolder(this.files, this.workspace, editor);
        if (!project) {
            if (!sourcePath(name)) throw new Error('Open a Lua or FrameXML file, or an addon with a matching TOC.');
            return { addon: name.replace(/\.[^.]+$/, ''), targetId, files: [{ path: name, content }] };
        }
        const active = project.folder.relative(editor.uri)?.toString();
        return this.project(project.folder, targetId, new Map([[active, content]]), active);
    }

    async proposal(draft, root) {
        if (!draft.snapshot) {
            return {
                addon: draft.name,
                targetId: draft.target.id,
                files: draft.files.filter(file => sourcePath(file.name)).map(file => ({ path: file.name, content: file.content })),
            };
        }
        const sources = new Map(draft.snapshot.files.map(file => [file.path, file.content]));
        for (const file of draft.files) sources.set(file.name, file.content);
        return this.project(root, draft.target.id, sources);
    }

    async read(folder, path) {
        const uri = folder.resolve(path);
        const stat = await this.existing.checkPath(uri);
        if (!stat.isFile || stat.size > maxSource * 4) throw new Error('This preview source is unavailable.');
        const disk = (await this.files.read(uri, { limits: { size: maxSource * 4 } })).value;
        return this.models.get(uri.toString())?.getText() ?? disk;
    }

    async texture(folder, addon, texture, tint) {
        const path = texturePath(addon, texture);
        if (!path) return;
        const paths = /\.(blp|tga)$/i.test(path) ? [path] : [path + '.blp', path + '.tga'];
        for (const candidate of paths) {
            try {
                const uri = folder.resolve(candidate);
                const stat = await this.existing.checkPath(uri);
                if (!stat.isFile || stat.size > 4000000) continue;
                const { value } = await this.files.readFile(uri, { limits: { size: 4000000 } });
                const image = /\.blp$/i.test(candidate) ? decodeBlp(value.buffer) : decodeTga(value.buffer);
                if (tint) {
                    for (let i = 0; i < image.data.length; i++) image.data[i] *= tint[i & 3];
                }
                const canvas = document.createElement('canvas');
                canvas.width = image.width;
                canvas.height = image.height;
                canvas.getContext('2d').putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
                return canvas.toDataURL();
            } catch {
                // Try the other standard WoW extension when the path has no extension.
            }
        }
    }

    async manifest(folder, target, overlays) {
        const info = await this.existing.checkPath(folder);
        if (!info.isDirectory) throw new Error('The addon folder is unavailable.');
        const manifests = new Map((info.children ?? []).filter(file => file.isFile && !file.isSymbolicLink)
            .map(file => [file.name.toLowerCase(), file.name]));
        const toc = tocCandidates(info.name, target).map(name => manifests.get(name.toLowerCase())).find(Boolean);
        const manifest = toc && readToc(overlays.get(toc) ?? await this.read(folder, toc), target);
        if (manifest && !manifest.allowed) throw new Error(info.name + ' excludes ' + target.label + '.');
        return { name: info.name, manifest };
    }

    async project(folder, targetId, overlays, active) {
        const target = targets.find(value => value.id === targetId);
        if (!target) throw new Error('Select a client target for the Lua preview.');
        const { name, manifest } = await this.manifest(folder, target, overlays);
        const messages = [];
        if (!manifest) messages.push('No target TOC was found. Running the supplied editor sources.');
        if (manifest?.unresolved) messages.push('Some target-specific TOC directives could not be resolved.');
        const files = [];
        const visited = new Set();
        const loaded = new Map();
        const loading = new Set();
        let total = 0;
        async function append(addon, path, load, overrides) {
            const key = addon + '/' + path;
            if (!path || visited.has(key)) return;
            if (visited.size >= maxFiles) throw new Error('This addon exceeds the 512-file Lua preview limit.');
            visited.add(key);
            let content;
            try {
                content = overrides.get(path) ?? await load(path);
            } catch {
                messages.push(path + ' could not be loaded from the addon.');
                return;
            }
            total += content.length;
            if (content.length > maxSource || total > maxTotal) throw new Error('This addon is larger than the Lua preview source limit.');
            if (/\.xml$/i.test(path)) {
                for (const ref of sourceReferences(content)) {
                    const reference = relativeSource(path, ref);
                    if (reference) await append(addon, reference, load, overrides);
                    else messages.push(path + ' references a file outside the addon or an unsupported source type.');
                }
            }
            files.push({ addon, path, content });
        }
        const loadDependency = async dependency => {
            const key = dependency.toLowerCase();
            if (loaded.has(key)) return;
            if (loading.has(key)) throw new Error('The required addon dependencies form a cycle.');
            if (!/^[a-z0-9_-]+$/i.test(dependency)) throw new Error('The manifest names an invalid addon dependency.');
            const resource = folder.parent.resolve(dependency);
            if (!this.workspace.getWorkspaceRootUri(resource)) {
                throw new Error('Open the parent folder containing copies of ' + name + ' and ' + dependency + '.');
            }
            const overrides = new Map();
            const entry = await this.manifest(resource, target, overrides).catch(() => undefined);
            if (!entry?.manifest) throw new Error('The preview requires a compatible copy of ' + dependency + '.');
            loading.add(key);
            for (const next of entry.manifest.dependencies) await loadDependency(next);
            for (const path of entry.manifest.files) await append(entry.name, relativeSource('', path), file => this.read(resource, file), overrides);
            loading.delete(key);
            loaded.set(key, { folder: resource, name: entry.name, metadata: entry.manifest.metadata });
        };
        loading.add(name.toLowerCase());
        for (const dependency of manifest?.dependencies ?? []) await loadDependency(dependency);
        loaded.set(name.toLowerCase(), { folder, name, metadata: manifest?.metadata });
        const load = path => this.read(folder, path);
        const paths = manifest ? manifest.files : [...overlays.keys()].filter(sourcePath);
        for (const path of paths) await append(name, relativeSource('', path), load, overlays);
        if (active && sourcePath(active) && !visited.has(name + '/' + active)) {
            messages.push(active + ' is outside the current TOC load order. Running the open file as a preview entry.');
            await append(name, active, load, overlays);
        }
        const unreferenced = [...overlays.keys()].filter(path => sourcePath(path) && !visited.has(name + '/' + path));
        if (unreferenced.length) messages.push('Outside this target’s load order: ' + unreferenced.join(', '));
        const assetOwner = file => loaded.get(file.replaceAll('\\', '/').split('/')[2]?.toLowerCase());
        return {
            addon: name, targetId, files, messages: messages.slice(0, 12),
            manifests: [...loaded.values()].map(({ name, metadata }) => ({ name, metadata })),
            resolveTexture: async (texture, tint) => {
                const addon = assetOwner(texture);
                if (addon) return this.texture(addon.folder, addon.name, texture, tint);
            },
            resolveFont: async font => {
                const addon = assetOwner(font);
                const relative = addon && texturePath(addon.name, font);
                if (!relative || !/\.(ttf|otf)$/i.test(relative)) return;
                const uri = addon.folder.resolve(relative);
                const stat = await this.existing.checkPath(uri);
                if (!stat.isFile || stat.size > 2000000) return;
                return (await this.files.readFile(uri, { limits: { size: 2000000 } })).value.buffer;
            },
        };
    }
}

module.exports = { LuaPreviewSources, relativeSource };
