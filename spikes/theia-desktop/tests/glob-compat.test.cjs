'use strict';

const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, realpath, rm, writeFile } = require('node:fs/promises');
const { createRequire } = require('node:module');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');

const extractor = require.resolve('@theia/localization-manager/lib/localization-extractor.js');

async function fixture(t) {
    const parent = await realpath(tmpdir());
    const root = await mkdtemp(path.join(parent, 'goblinator-glob-'));
    assert.equal(path.dirname(root), parent);
    t.after(() => rm(root, { recursive: true, force: true }));
    return root;
}

test('legacy callers retain callback and synchronous globbing through the patched matcher', async t => {
    const root = await fixture(t);
    const cwd = path.join(root, 'addon files');
    await mkdir(cwd);
    for (const name of ['Beta.lua', 'Alpha.lua', 'Excluded.lua', 'Notes [draft].txt']) {
        await writeFile(path.join(cwd, name), '');
    }

    const glob = createRequire(extractor)('glob');
    assert.equal(glob, require('../compat/glob-callbacks'));
    assert.deepEqual(await promisify(glob.glob)('*.lua', { cwd, ignore: ['Excluded.lua'] }), ['Alpha.lua', 'Beta.lua']);
    assert.deepEqual(glob.glob.sync('*.lua', { cwd }), ['Alpha.lua', 'Beta.lua', 'Excluded.lua']);
    assert.equal(glob.hasMagic('Quest{One,Two}.lua'), true);
    const literal = 'Notes [draft].txt';
    assert.deepEqual(glob.sync(literal, { cwd, nonull: true }), [literal]);
    assert.deepEqual(glob.sync('Excluded.lua', { cwd, nonull: true, ignore: ['Excluded.lua'] }), []);
    const absolute = await promisify(glob)(path.join(cwd, 'Alpha.lua'));
    assert.deepEqual(absolute.map(file => path.normalize(file)), [path.join(cwd, 'Alpha.lua')]);
});

test('Theia localization can extract messages from source files with the adapter installed', async t => {
    const root = await fixture(t);
    const source = path.join(root, 'src');
    await mkdir(source);
    await writeFile(path.join(source, 'example.ts'), "nls.localize('goblinator/hello', 'Hello, Goblinator');\n");
    const output = path.join(root, 'nls.json');
    await require(extractor).extract({ root, output, files: ['src/**/*.ts'] });
    assert.equal(JSON.parse(await readFile(output, 'utf8')).goblinator.hello, 'Hello, Goblinator');
});
