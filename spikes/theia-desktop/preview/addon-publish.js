const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { validateDraft } = require('./addon-draft');

async function publishAddon(request, disk = fs) {
    const { name, files } = validateDraft(request?.name, request?.targetId, request?.source);
    let root;
    try {
        root = await disk.realpath(fileURLToPath(request.root));
        if (!(await disk.stat(root)).isDirectory()) throw new Error();
    } catch {
        throw new Error('The workspace folder is unavailable.');
    }
    const folder = path.join(root, name);
    try {
        await disk.mkdir(folder);
    } catch (error) {
        throw new Error(error.code === 'EEXIST'
            ? 'An item already exists with this addon name. Choose a different name.'
            : 'Could not create the addon folder in the workspace.');
    }

    const created = [];
    try {
        // Write the manifest last so an incomplete addon is never advertised to the client.
        for (const file of files) {
            const destination = path.join(folder, file.name);
            const handle = await disk.open(destination, 'wx');
            created.push(destination);
            try {
                await handle.writeFile(file.content, 'utf8');
            } finally {
                await handle.close();
            }
        }
    } catch {
        const removed = await Promise.allSettled(created.map(file => disk.unlink(file)));
        const folderRemoved = await disk.rmdir(folder).then(() => true, () => false);
        throw new Error(folderRemoved && removed.every(result => result.status === 'fulfilled')
            ? 'Could not write the addon. The attempted creation was rolled back.'
            : 'Could not finish writing the addon. Inspect the destination before retrying.');
    }
}

module.exports = { publishAddon };
