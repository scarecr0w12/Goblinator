import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import toc from '../preview/toc.js';

const extractorFiles = {
    'reference-data.mjs': 'a10be520514b4064e7e3721c837a503eb9a42249789188f78e2c7f5ee9342857',
    'audit-api-coverage.mjs': 'e39dde05442e5bf467ca304329402923a276dec23672af1808ff93e084642427',
    'lib.mjs': 'cccb198e64c3fdde7723fa4f9bd4a543a3a11bdd0b5b1a4340dd9e45d8bdfb55',
};
const [id, source, treeFile, extractorDirectory] = process.argv.slice(2);
if (!['retail', 'era', 'anniversary'].includes(id) || !source || !treeFile || !extractorDirectory) {
    throw new Error('Usage: node scripts/import-wow-ui-source.mjs <retail|era|anniversary> <source directory> <Git tree JSON> <extractor directory>');
}

const target = toc.targets.find(entry => entry.id === id);
const commit = toc.sourceCommits[id];
const tree = JSON.parse(await readFile(treeFile, 'utf8'));
const base = 'Interface/AddOns/Blizzard_APIDocumentationGenerated';
if (tree.sha !== commit || tree.truncated !== false || !Array.isArray(tree.tree)) throw new Error('Expected a complete Git tree at ' + commit);
const blobs = new Map(tree.tree.filter(entry => entry.type === 'blob').map(({ path, sha }) => [path, sha]));

async function verifiedText(path) {
    const data = await readFile(join(source, path));
    const sha = createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    if (blobs.get(path) !== sha) throw new Error('Source blob does not match the pinned Git tree: ' + path);
    return data.toString('utf8');
}

if ((await verifiedText('version.txt')).trim() !== target.build) throw new Error('Unexpected source build.');
const names = (await readdir(join(source, base))).filter(name => name.endsWith('.lua')).sort();
const expected = [...blobs.keys()].filter(path => path.startsWith(base + '/') && path.endsWith('.lua')).sort();
if (!names.length || JSON.stringify(names.map(name => `${base}/${name}`)) !== JSON.stringify(expected) ||
    names.some(name => !/^[A-Za-z0-9_]+\.lua$/.test(name))) throw new Error('The generated Lua file inventory differs from the pinned Git tree.');

for (const [filename, hash] of Object.entries(extractorFiles)) {
    const data = await readFile(join(extractorDirectory, filename));
    if (createHash('sha256').update(data).digest('hex') !== hash) throw new Error('Unexpected upstream extractor: ' + filename);
}
const { extractReferenceRecords } = await import(pathToFileURL(resolve(extractorDirectory, 'reference-data.mjs')).href);
const records = [];
for (const name of names) {
    const data = await verifiedText(`${base}/${name}`);
    for (const record of extractReferenceRecords(data, name).records) {
        records.push([record.symbol, record.kind, name, record.source.line, record.environment ?? 'All', record.declaration]);
    }
}
if (!records.length) throw new Error('The verified Lua sources produced no declarations.');
const metadata = { build: target.build, interface: target.interface, commit };
const catalog = ['{', '  ' + JSON.stringify(metadata).slice(1, -1) + ',', '  "records": [',
    records.map(record => '    ' + JSON.stringify(record)).join(',\n'), '  ]', '}', ''].join('\n');
await writeFile(fileURLToPath(new URL(`../preview/api-data/catalog-${id}.json`, import.meta.url)), catalog);
process.stdout.write(`${id} ${target.build}: ${records.length} declarations from ${names.length} verified files\n`);
