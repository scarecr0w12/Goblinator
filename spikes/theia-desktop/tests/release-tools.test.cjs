const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const http = require('node:http');
const { createHash } = require('node:crypto');
const Zip = require('adm-zip');
const { sourceControl } = require('../preview/source-control');
const { CurseForge } = require('../preview/curseforge');

async function sandbox(t) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'goblinator-release-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    return dir;
}

test('stage, unstage, review, commit, push, fetch and pull through a disposable origin', async t => {
    const dir = await sandbox(t);
    const repo = path.join(dir, 'Example');
    await fs.mkdir(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' }).toString().trim();
    const run = (op, value) => sourceControl(pathToFileURL(repo).href, op, value);
    await assert.rejects(run('status'), /Initialize|initialize/);
    await run('init');
    git('config', 'user.name', 'Preview Test');
    git('config', 'user.email', 'test@example.invalid');
    await fs.writeFile(path.join(repo, 'A B.lua'), 'print(1)\n');
    assert.equal((await run('stage', 'A B.lua')).files[0].code, 'A ');
    assert.equal((await run('unstage', 'A B.lua')).files[0].code, '??');
    await run('stage', 'A B.lua');
    assert.match(await run('stagedDiff', 'A B.lua'), /print\(1\)/);
    await run('commit', 'First addon');
    await assert.rejects(run('addOrigin', 'https://fake:token@github.com/test/project.git'), /URL/);
    assert.equal((await run('addOrigin', 'https://github.com/example/test.git')).origin, 'https://github.com/example/test.git');
    const remote = path.join(dir, 'origin.git');
    git('init', '--bare', remote);
    git('remote', 'set-url', 'origin', remote);
    await run('push');
    const clone = path.join(dir, 'clone');
    await fs.mkdir(clone);
    const config = path.join(dir, 'test.gitconfig');
    const url = 'https://github.com/example/fixture.git';
    git('config', '--file', config, 'url.' + pathToFileURL(remote).href + '.insteadOf', url);
    const originalConfig = process.env.GIT_CONFIG_GLOBAL;
    try {
        process.env.GIT_CONFIG_GLOBAL = config;
        const cloned = await sourceControl(pathToFileURL(clone).href, 'clone', url);
        assert.equal(cloned.files.length, 0);
        assert.equal(await fs.readFile(path.join(clone, 'A B.lua'), 'utf8').then(s => s.trim()), 'print(1)');
    } finally {
        if (originalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
        else process.env.GIT_CONFIG_GLOBAL = originalConfig;
    }
    const peer = path.join(dir, 'peer');
    git('clone', '-b', git('branch', '--show-current'), remote, peer);
    await fs.writeFile(path.join(peer, 'A B.lua'), 'print(2)\n');
    git('-C', peer, '-c', 'user.name=Peer', '-c', 'user.email=peer@example.invalid', 'commit', '-am', 'Update');
    git('-C', peer, 'push');
    await run('fetch');
    assert.equal((await run('pull')).files.length, 0);
    assert.equal(await fs.readFile(path.join(repo, 'A B.lua'), 'utf8').then(s => s.trim()), 'print(2)');

    await fs.writeFile(path.join(repo, 'local.lua'), 'print("local")');
    await run('stage', 'local.lua');
    await run('commit', 'Local change');
    const localHead = git('rev-parse', 'HEAD');
    await fs.writeFile(path.join(peer, 'A B.lua'), 'print(3)\n');
    git('-C', peer, '-c', 'user.name=Peer', '-c', 'user.email=peer@example.invalid', 'commit', '-am', 'Peer change');
    git('-C', peer, 'push');
    const remoteHead = git('-C', peer, 'rev-parse', 'HEAD');
    await assert.rejects(run('push'), /diverged/);
    await assert.rejects(run('pull'), /diverg|fast-forward/);
    assert.equal(git('rev-parse', 'HEAD'), localHead);
    assert.equal(git('--git-dir', remote, 'rev-parse', 'refs/heads/' + git('branch', '--show-current')), remoteHead);
});

test('CurseForge sends the exact reviewed ZIP and metadata once, with an author token', async t => {
    const dir = await sandbox(t);
    const folder = path.join(dir, 'Example');
    await fs.mkdir(folder);
    for (const [name, data] of Object.entries({ 'Example.toc': 'Main.lua', 'Main.lua': 'print(1)', '.env': 'secret', 'LICENSE': 'notice' })) {
        await fs.writeFile(path.join(folder, name), data);
    }
    const packages = [];
    const server = http.createServer(async (req, res) => {
        if (req.headers['x-api-token'] !== 'fixture') { res.writeHead(403).end(); return; }
        if (req.url === '/api/game/versions') { res.end(JSON.stringify([{ id: 42, name: 'Test build', slug: 'test' }])); return; }
        const form = await new Request('http://localhost', { method: 'POST', headers: req.headers, body: req, duplex: 'half' }).formData();
        packages.push({ url: req.url, metadata: JSON.parse(form.get('metadata')), bytes: form.has('file') ? Buffer.from(await form.get('file').arrayBuffer()) : undefined });
        res.end('{"id":123}');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const forge = new CurseForge('http://127.0.0.1:' + server.address().port);
    await assert.rejects(forge.versions('wrong'), /403/);
    const versions = await forge.versions('fixture');
    const draft = { project: 15, releaseType: 'alpha', gameVersions: versions.map(row => row.id), changelog: 'Changes', displayName: 'v1', manual: true, relations: [{ slug: 'ace3', type: 'requiredDependency' }] };
    const root = pathToFileURL(dir).href;
    const reviewed = await forge.prepare(root, 'Example', draft);
    assert.deepEqual(reviewed.files.sort(), ['Example/Example.toc', 'Example/LICENSE', 'Example/Main.lua'].sort());
    await fs.writeFile(path.join(folder, 'Main.lua'), 'print(2)');
    assert.equal(await forge.upload(reviewed.key, 'fixture'), 123);
    await assert.rejects(forge.upload(reviewed.key, 'fixture'), /again/);
    assert.equal(packages.length, 1);
    assert.equal(packages[0].url, '/api/projects/15/upload-file');
    assert.equal(createHash('sha256').update(packages[0].bytes).digest('hex'), reviewed.sha256);
    assert.deepEqual(packages[0].metadata, reviewed.metadata);
    assert.deepEqual(reviewed.metadata.relations.projects, draft.relations);
    assert.equal(new Zip(packages[0].bytes).readAsText('Example/Main.lua'), 'print(1)');
    const update = await forge.prepare(root, '', { ...draft, fileId: 123 });
    assert.equal(await forge.upload(update.key, 'fixture'), 123);
    assert.equal(packages[1].url, '/api/projects/15/update-file');
    assert.equal(packages[1].metadata.fileID, 123);
    assert.equal(packages[1].bytes, undefined);
    assert.equal(packages[1].metadata.isMarkedForManualRelease, undefined);
    await fs.writeFile(path.join(dir, 'release.zip'), packages[0].bytes);
    assert.equal((await forge.prepare(root, 'release.zip', draft)).sha256, reviewed.sha256);
    await assert.rejects(forge.prepare(root, '..', draft), /inside this workspace/);
    await fs.writeFile(path.join(folder, '.pkgmeta'), 'externals:');
    await assert.rejects(forge.prepare(root, 'Example', draft), /built release ZIP/);
});

test('an interrupted CurseForge submission requires a new review before another request', async t => {
    const dir = await sandbox(t);
    const folder = path.join(dir, 'Example');
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, 'Example.toc'), '## Title: Example');
    let requests = 0;
    const server = http.createServer(async (req, res) => {
        for await (const chunk of req) void chunk;
        requests++;
        if (requests === 1) req.socket.destroy();
        else res.writeHead(429).end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const forge = new CurseForge('http://127.0.0.1:' + server.address().port);
    const prepare = () => forge.prepare(pathToFileURL(dir).href, 'Example', {
        project: 15, gameVersions: [42], releaseType: 'alpha', changelog: 'Test retry',
    });
    const old = await prepare();
    const current = await prepare();
    await assert.rejects(forge.upload(old.key, 'fixture'), /review.*again/i);
    assert.equal(requests, 0);
    await assert.rejects(forge.upload(current.key, 'fixture'), /Files page before retrying/);
    await assert.rejects(forge.upload(current.key, 'fixture'), /review.*again/i);
    assert.equal(requests, 1);
    const next = await prepare();
    await assert.rejects(forge.upload(next.key, 'fixture'), /429/);
    assert.equal(requests, 2);
});
