const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const puppeteer = require('puppeteer-core');

async function check(executable, directory, phase) {
    const workspace = path.join(directory, 'Upgrade.code-workspace');
    const profile = path.join(directory, 'profile');
    const config = path.join(directory, 'config');
    const portFile = path.join(profile, 'DevToolsActivePort');
    const baseline = phase === 'before';
    assert.ok(baseline || phase === 'after');
    await fs.rm(portFile, { force: true });
    const app = spawn(executable, [
        ...(baseline ? [workspace] : []), '--remote-debugging-port=0', '--user-data-dir=' + profile,
        '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    ], { env: { ...process.env, THEIA_CONFIG_DIR: config }, windowsHide: true });
    app.stdout.resume();
    app.stderr.pipe(process.stderr);
    const exited = new Promise(resolve => app.once('exit', resolve));
    let browser;
    try {
        let port;
        for (let i = 0; i < 250 && !port; i++) {
            if (app.exitCode !== null) throw Error('Installed app exited before its window opened.');
            port = await fs.readFile(portFile, 'utf8').then(s => Number(s.split('\n')[0]), () => undefined);
            if (!port) await delay(200);
        }
        assert.ok(port, 'Installed desktop debugging port');
        browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:' + port, defaultViewport: null });
        const target = await browser.waitForTarget(t => t.type() === 'page' && t.url().includes('index.html'));
        const page = await target.page();
        if (!baseline) {
            const recent = await page.waitForSelector('.goblinator-project-picker button[title$="Upgrade.code-workspace"]', { visible: true });
            await recent.click();
        }
        await page.waitForFunction(() => decodeURI(location.hash).endsWith('/Upgrade.code-workspace') &&
            document.querySelector('.studio-project-target'), { timeout: 60000 });
        if (baseline) await page.select('.studio-project-target', 'retail');
        await page.waitForFunction(() => document.querySelector('.studio-project-target')?.value === 'retail');
        await page.click('#shell-tab-explorer-view-container');
        await page.waitForFunction(() => ['StudioFixture', 'Companion'].every(name =>
            [...document.querySelectorAll('#files .theia-TreeNode')].some(n => n.textContent.trim() === name)));
        await page.evaluate(() => window.electronTheiaCore.close());
        const timeout = new AbortController();
        try {
            await Promise.race([exited, delay(30000, undefined, { signal: timeout.signal }).then(() => { throw Error('App did not close.'); })]);
        } finally { timeout.abort(); }
        console.log(baseline ? 'Baseline saved the Retail target and multi-root workspace.' :
            'Upgraded app reopened the saved workspace from Recent projects with both addon folders and the Retail target.');
    } finally {
        browser?.disconnect();
        if (app.exitCode === null) app.kill();
    }
}

check(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
