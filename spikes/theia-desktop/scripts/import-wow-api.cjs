const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { targets } = require('../preview/toc');

const plugin = process.argv[2];
if (!plugin) throw new Error('Pass the root of an installed WoWAddonAPIAgents plugin.');

const skills = join(plugin, 'skills');
const manifest = JSON.parse(readFileSync(join(skills, 'wow-api-index/references/generated/manifest.json'), 'utf8'));
if (manifest.schemaVersion !== 2 || manifest.sourceRepository !== 'Gethe/wow-ui-source' ||
    manifest.sourceBasePath !== 'Interface/AddOns/Blizzard_APIDocumentationGenerated') {
    throw new Error('Unsupported WoWAddonAPIAgents catalog manifest.');
}

const ids = { forever: 'forever', retail: 'retail', mists: 'classic' };
const snapshots = new Map();
for (const target of targets) {
    const upstream = manifest.targets[ids[target.id]];
    if (upstream?.version !== target.build) continue;
    if (!/^[a-f0-9]{40}$/.test(upstream.commit)) throw new Error('Invalid commit for ' + target.id);
    snapshots.set(target.id, { build: target.build, interface: target.interface, commit: upstream.commit, records: [] });
}
if (!snapshots.size) throw new Error('No catalog build matches a Goblinator profile.');

for (const chunk of manifest.chunks) {
    if (!/^[a-z0-9/-]+\/catalog\.json$/.test(chunk.path)) throw new Error('Invalid catalog path.');
    const text = readFileSync(join(skills, chunk.path), 'utf8').replace(/\r\n/g, '\n');
    if (createHash('sha256').update(text).digest('hex') !== chunk.sha256) throw new Error('Catalog hash mismatch: ' + chunk.path);
    const catalog = JSON.parse(text);
    if (catalog.schemaVersion !== 3) throw new Error('Unsupported catalog schema: ' + chunk.path);
    for (const entry of catalog.declarations) {
        for (const [id, snapshot] of snapshots) {
            const at = entry.targets[ids[id]];
            if (!at) continue;
            if (!/^[A-Za-z0-9_]+\.lua$/.test(at.file) || !Number.isSafeInteger(at.line) || at.line < 1) {
                throw new Error('Invalid source location for ' + entry.symbol);
            }
            snapshot.records.push([entry.symbol, entry.kind, at.file, at.line, entry.environment ?? 'All', entry.declaration]);
        }
    }
}

for (const [id, snapshot] of snapshots) {
    if (snapshot.records.length !== manifest.targets[ids[id]].records) throw new Error('Incomplete catalog for ' + id);
}

const directory = join(__dirname, '../preview/api-data');
mkdirSync(directory, { recursive: true });
const data = [...snapshots].map(([id, { records, ...metadata }]) =>
    `${JSON.stringify(id)}: {\n  ${JSON.stringify(metadata).slice(1, -1)},\n  "records": [\n` +
    records.map(record => '    ' + JSON.stringify(record)).join(',\n') + '\n  ]\n}');
const license = readFileSync(join(plugin, 'LICENSE'), 'utf8');
writeFileSync(join(directory, 'catalog.json'), '{\n' + data.join(',\n') + '\n}\n');
writeFileSync(join(directory, 'WoWAddonAPIAgents-LICENSE.txt'), license);
console.log([...snapshots].map(([id, snapshot]) => `${id} ${snapshot.build}: ${snapshot.records.length} declarations`).join('\n'));
