const { sourcePath } = require('./addon-edits');
const { findAddonFolder } = require('./addon-project-panel');
const { readFrameXml } = require('./framexml');
const { readToc, targets, tocCandidates } = require('./toc');
const { maxFiles, maxSource, maxTotal } = require('./lua-preview-limits');
const { decodeBlp, decodeTga, texturePath } = require('./wow-texture');
const { parseDocument } = require('yaml');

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

function loadFailure(message, uri, line) {
    const error = new Error(message);
    if (uri) error.location = { uri, line };
    return error;
}

class LuaPreviewSources {
    constructor(fileService, workspace, models, existing) {
        this.files = fileService;
        this.workspace = workspace;
        this.models = models;
        this.existing = existing;
    }

    async live(editor, targetId, entryUri = editor?.uri) {
        if (!entryUri) throw new Error('Open a Lua, FrameXML, or TOC file to run a preview.');
        const name = entryUri.path.base;
        const content = editor?.uri.isEqual(entryUri) ? editor.document.getText() : this.models.get(entryUri.toString())?.getText();
        const inWorkspace = entryUri.scheme === 'file' && this.workspace.getWorkspaceRootUri(entryUri);
        const project = inWorkspace && await findAddonFolder(this.files, this.workspace, { uri: entryUri });
        if (!project) {
            if (!sourcePath(name)) throw new Error('Open a Lua or FrameXML file, or an addon with a matching TOC.');
            const addon = name.replace(/\.[^.]+$/, '');
            return { addon, targetId, files: [{ path: name, content }], locations: new Map([[addon + '/' + name, entryUri]]) };
        }
        const active = project.folder.relative(entryUri)?.toString();
        return this.project(project.folder, targetId, new Map(content === undefined ? [] : [[active, content]]), active);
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

    async read(folder, path, limit = maxSource * 4) {
        const uri = folder.resolve(path);
        const stat = await this.existing.checkPath(uri);
        if (!stat.isFile || stat.size > limit) throw new Error('This preview source is unavailable.');
        return this.models.get(uri.toString())?.getText() ?? (await this.files.read(uri, { limits: { size: limit } })).value;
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
        const manifest = toc && readToc(overlays.get(toc) ?? await this.read(folder, toc, maxTotal), target);
        return { name: info.name, toc, manifest, folder };
    }

    async packageHint(folder, path) {
        for (const name of ['.pkgmeta', 'pkgmeta.yaml']) {
            try {
                const uri = folder.resolve(name);
                const stat = await this.existing.checkPath(uri);
                if (!stat.isFile || stat.size > 128000) continue;
                const source = this.models.get(uri.toString())?.getText() ?? (await this.files.read(uri, { limits: { size: 128000 } })).value;
                if (source.length > 128000) continue;
                const doc = parseDocument(source);
                const external = doc.get('externals');
                if (doc.errors.length || !Array.isArray(external?.items)) continue;
                for (const item of external.items) {
                    if (typeof item.key?.value !== 'string') continue;
                    const destination = item.key.value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
                    if (path === destination || path.startsWith(destination + '/')) {
                        return ' ' + name + ' declares ' + destination + ' as a package external.';
                    }
                }
            } catch { /* Packaging evidence is optional. */ }
        }
        return '';
    }

    async project(folder, targetId, overlays, active) {
        const target = targets.find(value => value.id === targetId);
        if (!target) throw new Error('Select a client target for the Lua preview.');
        const root = await this.manifest(folder, target, overlays);
        const { name, manifest } = root;
        const messages = [];
        const context = target.label + ' ' + target.build + ' · ' + name + (root.toc ? '/' + root.toc : '');
        if (!manifest) throw loadFailure(context + ' · No matching manifest. Looked for ' + tocCandidates(name, target).join(', ') + '.');
        const files = [];
        const locations = new Map();
        const visited = new Set();
        const loaded = new Map();
        const loading = new Set();
        let total = 0;
        const append = async (entry, path, overrides, chain, origin) => {
            const addon = entry.name;
            const key = addon + '/' + path;
            if (visited.has(key)) return;
            if (visited.size >= maxFiles) throw new Error('This addon exceeds the 512-file Lua preview limit.');
            visited.add(key);
            let content;
            try {
                content = overrides.get(path) ?? await this.read(entry.folder, path);
            } catch {
                const hint = await this.packageHint(entry.folder, path);
                throw loadFailure(context + ' · Could not read ' + key + '. ' + chain.join(' → ') + hint, origin?.uri, origin?.line);
            }
            locations.set(key, entry.folder.resolve(path));
            total += content.length;
            if (content.length > maxSource || total > maxTotal) throw new Error('This addon is larger than the Lua preview source limit.');
            if (/\.xml$/i.test(path)) {
                const model = readFrameXml(content);
                if (!model.root) throw loadFailure(context + ' · ' + key + ' · ' + model.message, entry.folder.resolve(path), 1);
                for (const child of model.root.children) {
                    if (!['Script', 'Include'].includes(child.type) || !child.attrs.file) continue;
                    const line = child.line;
                    const ref = relativeSource(path, child.attrs.file);
                    const via = [...chain, key + ':' + line];
                    if (!ref) throw loadFailure(context + ' · Unsupported include ' + child.attrs.file + '. ' + via.join(' → '), entry.folder.resolve(path), line);
                    await append(entry, ref, overrides, via, { uri: entry.folder.resolve(path), line });
                }
            }
            files.push({ addon, path, content });
        };
        const loadAddon = async (entry, edits, parents) => {
            const key = entry.name.toLowerCase();
            const tocPath = entry.name + '/' + entry.toc;
            const uri = entry.folder.resolve(entry.toc);
            const manifest = entry.manifest;
            if (!manifest.allowed) throw loadFailure(context + ' · ' + [...parents, tocPath + ':' + manifest.exclusionLine].join(' → ') +
                ' excludes this game type.', uri, manifest.exclusionLine);
            loading.add(key);
            for (const entry of [...manifest.dependencyEntries, ...manifest.optionalEntries]) {
                const { name: dependency, line } = entry;
                const optional = manifest.optionalEntries.includes(entry);
                const depKey = dependency.toLowerCase();
                if (loaded.has(depKey)) continue;
                const via = [...parents, tocPath + ':' + line];
                const fail = why => loadFailure(context + ' · ' + via.join(' → ') + ' requires ' + dependency + '. ' + why, uri, line);
                if (optional && (loading.has(depKey) || !/^[a-z0-9_-]+$/i.test(dependency))) continue;
                if (loading.has(depKey)) throw fail('Required dependencies form a cycle.');
                if (!/^[a-z0-9_-]+$/i.test(dependency)) throw fail('Unsupported dependency folder name.');
                const resource = folder.parent.resolve(dependency);
                if (!this.workspace.getWorkspaceRootUri(resource)) {
                    if (optional) continue;
                    throw fail('Open a workspace containing both addon folders.');
                }
                const nextEdits = new Map();
                const next = await this.manifest(resource, target, nextEdits).catch(() => undefined);
                if (optional && !next?.manifest?.allowed) continue;
                if (!next?.manifest) throw fail('No readable sibling with a matching TOC was found.');
                await loadAddon(next, nextEdits, via);
            }
            for (const { file, line } of manifest.entries) {
                const path = relativeSource('', file);
                const via = [...parents, tocPath + ':' + line];
                if (/\[|\]/.test(file)) throw loadFailure(context + ' · Unresolved TOC directive in ' + file + '. ' + via.join(' → '), uri, line);
                if (path) await append(entry, path, edits, via, { uri, line });
                else if (/\.(lua|xml)$/i.test(file)) throw loadFailure(context + ' · Unsupported source path ' + file + '. ' + via.join(' → '), uri, line);
            }
            loading.delete(key);
            loaded.set(key, { folder: entry.folder, name: entry.name, metadata: manifest.metadata });
        };
        await loadAddon(root, overlays, []);
        const unreferenced = [...new Set([active, ...overlays.keys()])].filter(path => sourcePath(path) && !visited.has(name + '/' + path));
        if (unreferenced.length) messages.push('Outside this target’s load order: ' + unreferenced.join(', '));
        if (!files.length) throw loadFailure(context + ' · No Lua or FrameXML files were selected by this manifest. ' + messages.join(' '),
            root.folder.resolve(root.toc), 1);
        const assetOwner = file => loaded.get(file.replaceAll('\\', '/').split('/')[2]?.toLowerCase());
        return {
            addon: name, targetId, files, messages: messages.slice(0, 12), context, locations,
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
