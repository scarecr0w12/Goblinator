const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { createHash, randomUUID } = require('node:crypto');
const Zip = require('adm-zip');

const limit = 128 * 1024 * 1024;
const runtimeFile = /\.(toc|lua|xml|blp|tga|png|jpg|dds|ogg|mp3|wav|ttf|otf|ttc|atlas|m2|skin|anim)$/i;
const legalFile = /^(license|licence|copying|notice)(?:[.-].*)?$/i;
const devDirectory = /^(?:node_modules|tests?|spec|coverage|build|dist|tools)$/i;
const id = value => Number.isSafeInteger(value) && value > 0;

async function folderZip(folder) {
    const zip = new Zip();
    let total = 0, count = 0;
    async function add(directory, prefix) {
        const items = await fs.readdir(directory, { withFileTypes: true });
        if (directory === folder && items.some(item => /^(?:\.pkgmeta(?:[.-].*)?|pkgmeta\.ya?ml)$/i.test(item.name))) {
            throw new Error('This addon has packager instructions. Select its built release ZIP to preserve those instructions.');
        }
        for (const item of items) {
            if (item.name.startsWith('.') || item.isSymbolicLink()) continue;
            const file = path.join(directory, item.name);
            const name = prefix + '/' + item.name;
            if (item.isDirectory() && !devDirectory.test(item.name)) await add(file, name);
            if (!item.isFile() || !(runtimeFile.test(item.name) || legalFile.test(item.name))) continue;
            total += (await fs.stat(file)).size;
            if (total > limit || ++count > 20000) throw new Error('Select a prepared release ZIP for this addon.');
            zip.addFile(name, await fs.readFile(file));
        }
    }
    await add(folder, path.basename(folder));
    return zip.toBufferPromise();
}

async function archive(root, input) {
    const base = await fs.realpath(fileURLToPath(root));
    const source = await fs.realpath(path.resolve(base, input || '.'));
    const relative = path.relative(base, source);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('Select an addon folder or release ZIP inside this workspace.');
    const info = await fs.stat(source);
    if (!info.isDirectory() && (!info.isFile() || !/\.zip$/i.test(source) || info.size > limit)) throw new Error('Choose a folder or a release ZIP up to 128 MiB.');
    const bytes = info.isDirectory() ? await folderZip(source) : await fs.readFile(source);
    const entries = new Zip(bytes).getEntries();
    if (entries.length > 20000) throw new Error('The package contains too many entries.');
    const files = [];
    const roots = new Set(), manifests = new Set(), unique = new Set();
    for (const entry of entries) {
        const name = entry.entryName;
        const parts = name.replace(/\/$/, '').split('/');
        if (parts.some(part => !part || part.startsWith('.') || /[:\\\x00-\x1f]/.test(part)) ||
            ((entry.attr >>> 16) & 0xf000) === 0xa000 || (entry.header.flags & 1)) throw new Error('Remove hidden, encrypted or linked entries and invalid paths from the ZIP.');
        if (entry.isDirectory) continue;
        if (parts.length < 2 || unique.has(name.toLowerCase())) throw new Error('Use unique paths inside top-level addon folders.');
        unique.add(name.toLowerCase());
        roots.add(parts[0]);
        if (parts.length === 2 && /\.toc$/i.test(parts[1]) && (parts[1].toLowerCase() === parts[0].toLowerCase() + '.toc' ||
            parts[1].toLowerCase().startsWith(parts[0].toLowerCase() + '_') || parts[1].toLowerCase().startsWith(parts[0].toLowerCase() + '-'))) manifests.add(parts[0]);
        files.push(name);
    }
    if (!roots.size || [...roots].some(root => !manifests.has(root))) throw new Error('Each top-level addon folder needs its matching .toc manifest.');
    return { bytes, files, filename: path.basename(source) + (info.isDirectory() ? '.zip' : ''), hash: createHash('sha256').update(bytes).digest('hex') };
}

class CurseForge {
    constructor(origin = 'https://wow.curseforge.com') { this.origin = origin; }

    async request(route, token, body) {
        if (!token?.trim()) throw new Error('Enter your CurseForge author API token.');
        let response;
        try {
            response = await fetch(this.origin + route, { method: body ? 'POST' : 'GET', headers: { 'X-Api-Token': token.trim() },
                body, redirect: 'error', signal: AbortSignal.timeout(body ? 120000 : 20000) });
        } catch {
            throw new Error(body ? 'The upload response was lost. Check the project’s Files page before retrying.' : 'Could not reach the CurseForge author API.');
        }
        if (!response.ok) {
            const reason = { 401: 'Check the author API token.', 403: 'Check the token and project permissions.', 404: 'Check the project ID.', 429: 'Retry after the service rate limit resets.' };
            throw new Error('CurseForge returned HTTP ' + response.status + '. ' + (reason[response.status] || 'Check the release details and project Files page.'));
        }
        return response.json();
    }

    async versions(token) {
        const rows = await this.request('/api/game/versions', token);
        if (!Array.isArray(rows)) throw new Error('Invalid version catalog from CurseForge.');
        return rows.filter(row => id(row.id) && typeof row.name === 'string').map(({ id, name, slug }) => ({ id, name, slug }));
    }

    async prepare(root, input, draft) {
        this.review = undefined;
        const { project, gameVersions, releaseType, displayName, changelog, manual } = draft;
        if (!id(project) || !Array.isArray(gameVersions) || !gameVersions.length || !gameVersions.every(id) ||
            !['alpha', 'beta', 'release'].includes(releaseType) || !changelog?.trim()) throw new Error('Choose a project, game versions, release channel and changelog.');
        const relations = (draft.relations || []).map(({ slug, type }) => {
            if (!/^[a-z0-9][a-z0-9-]*$/i.test(slug) || !['embeddedLibrary', 'incompatible', 'optionalDependency', 'requiredDependency', 'tool'].includes(type)) {
                throw new Error('Enter a valid project slug and relation type for each dependency.');
            }
            return { slug, type };
        });
        const update = draft.fileId !== undefined;
        if (update && !id(draft.fileId)) throw new Error('Enter the numeric ID of the existing CurseForge file.');
        const pack = update ? undefined : await archive(root, input);
        const metadata = { gameVersions: [...new Set(gameVersions)], releaseType, changelog: changelog.trim(), changelogType: 'markdown', ...(update ? { fileID: draft.fileId } : { isMarkedForManualRelease: !!manual }) };
        if (relations.length) metadata.relations = { projects: relations };
        if (displayName?.trim()) metadata.displayName = displayName.trim();
        const key = randomUUID();
        this.review = { key, pack, project, metadata };
        return { key, filename: pack?.filename, bytes: pack?.bytes.length, files: pack?.files || [], sha256: pack?.hash, project, metadata };
    }

    async upload(key, token) {
        const review = this.review;
        if (!review || review.key !== key) throw new Error('Review the release again before uploading.');
        if (!token?.trim()) throw new Error('Enter your CurseForge author API token.');
        this.review = undefined;
        const body = new FormData();
        body.append('metadata', JSON.stringify(review.metadata));
        if (review.pack) body.append('file', new Blob([review.pack.bytes], { type: 'application/zip' }), review.pack.filename);
        const route = review.pack ? 'upload-file' : 'update-file';
        const result = await this.request('/api/projects/' + review.project + '/' + route, token, body);
        if (!id(result?.id)) throw new Error('CurseForge did not return a file ID. Check the project Files page before retrying.');
        return result.id;
    }
}

module.exports = { CurseForge };
