// Pass the parent of Questie and QuestieDB, then optionally the packaged executable and evidence directory.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const puppeteer = require('puppeteer-core');

async function main() {
    const desktop = path.resolve(__dirname, '..');
    if (!process.argv[2]) throw new Error("Pass the directory containing Questie and QuestieDB.");
    const input = path.resolve(process.argv[2]);
    const executable = process.argv[3] ? path.resolve(process.argv[3]) : undefined;
    const output = process.argv[4] ? path.resolve(process.argv[4]) : path.join(desktop, 'dist', 'questie-smoke');
    await fs.mkdir(output, { recursive: true });
    const run = await fs.mkdtemp(path.join(output, 'run-'));
    const workspace = path.join(run, 'AddOns');
    for (const addon of ['Questie', 'QuestieDB']) {
        await fs.cp(path.join(input, addon), path.join(workspace, addon), { recursive: true });
    }
    const source = path.join(workspace, 'Questie/Modules/Options/QuestieOptionsWindow.lua');
    const original = await fs.readFile(source, 'utf8');
    const at = original.split(/\r?\n/).findIndex(line => line.includes('button:SetScript("OnClick", function()'));
    assert.ok(at >= 0, 'Expected the options side-tab callback');
    const profile = path.join(run, 'profile');
    const config = path.join(profile, 'theia');
    await fs.mkdir(config, { recursive: true });
    await fs.writeFile(path.join(config, 'settings.json'), JSON.stringify({
        'files.autoSave': 'off', 'security.workspace.trust.startupPrompt': 'never',
    }));
    const log = await fs.open(path.join(run, 'desktop.log'), 'w');
    const app = spawn(executable ?? require('electron'), [...(executable ? [] : [desktop]), workspace, '--remote-debugging-port=0',
        '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--user-data-dir=' + profile],
    { cwd: desktop, env: { ...process.env, THEIA_CONFIG_DIR: config }, stdio: ['ignore', log.fd, log.fd], windowsHide: true });
    const exit = new Promise(resolve => app.once('exit', resolve));
    let browser, page;
    const live = '.addon-studio-preview > .studio-lua-preview';
    const poll = { polling: 150, timeout: 90000 };
    try {
        let port;
        for (let i = 0; i < 150 && !port; i++) {
            if (app.exitCode !== null) throw new Error('Workbench exited');
            try { port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
            catch { await delay(200); }
        }
        browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:' + port, defaultViewport: null });
        page = await (await browser.waitForTarget(t => t.type() === 'page' && t.url().includes('index.html'))).page();
        await page.setViewport({ width: 1680, height: 1010 });
        await page.locator('#shell-tab-explorer-view-container').click();
        const row = name => page.waitForFunction(label => [...document.querySelectorAll('#files .theia-TreeNode')]
            .find(n => n.textContent.trim() === label), poll, name);
        await (await row('Questie')).evaluate(n => n.querySelector('.theia-ExpansionToggle').click());
        await (await row('Questie_Forever.toc')).evaluate(n => n.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })));
        await page.waitForFunction(() => document.querySelector('.studio-preview-filename')?.textContent === 'Questie_Forever.toc', poll);
        const marker = 'EDITED_QUESTIE_ICONS_HANDLER';
        const tab = live + ' button[title="$tabButton_icons"]';
        const waitStartup = async () => {
            await page.waitForFunction(scope => document.querySelector(scope + ' .studio-lua-status')?.textContent.includes(' · Lua simulation · '), poll, live);
            assert.match(await page.$eval(live + ' .studio-lua-status', n => n.textContent), /Forever.*Questie_Forever\.toc/);
            assert.equal(await page.$(tab), null, 'Settings should start closed');
        };
        const openSettings = async () => {
            await page.locator(live + ' input[aria-label="Preview slash command"]').fill('/questie');
            await page.locator(live + ' .studio-lua-command button').click();
            await page.waitForSelector(tab, { visible: true, timeout: poll.timeout });
            assert.equal(await page.$eval(tab, n => n.textContent.trim().toLowerCase()), 'icons');
            await page.waitForFunction(scope => {
                const area = document.querySelector(scope + ' [title="QuestieOptionsTab_Popup_general_Scroll"]')?.getBoundingClientRect();
                const labels = document.querySelectorAll(scope + ' [data-widget-type="FontString"]');
                return area?.height > 100 && [...labels].some(node => {
                    if (node.textContent !== 'Show Questie Map Button') return false;
                    const bounds = node.getBoundingClientRect();
                    return bounds.width > 0 && bounds.top >= area.top && bounds.bottom <= area.bottom;
                });
            }, poll, live);
        };
        await page.locator('[data-lua-preview="live"]').click();
        await waitStartup();
        await openSettings();
        console.log('Opened Questie settings through /questie');
        await page.screenshot({ path: path.join(run, 'settings.png') });
        await page.locator(live + ' button::-p-text(Find button handler)').click();
        await page.locator(tab).click();
        await page.waitForFunction(() => document.querySelector('.studio-preview-filename')?.textContent === 'QuestieOptionsWindow.lua', poll);
        // The source jump has placed the caret on the function definition. Append at its end.
        await page.keyboard.press('End');
        await page.keyboard.sendCharacter(' print("' + marker + '");');
        await page.waitForFunction(scope => document.querySelector(scope + ' .studio-lua-status')?.textContent.includes('Source changed'), poll, live);
        await page.screenshot({ path: path.join(run, 'handler.png') });
        await page.locator(live + ' [data-lua-preview="reset"]').click();
        await waitStartup();
        await openSettings();
        assert.doesNotMatch(await page.$eval(live + ' .studio-lua-output pre', n => n.textContent), new RegExp(marker));
        await page.locator(tab).click();
        await page.waitForFunction((scope, value) => document.querySelector(scope + ' .studio-lua-output pre')?.textContent.includes(value), poll, live, marker);
        await page.waitForSelector(live + ' [title="QuestieOptionsTab_Popup_icons"]', { visible: true, timeout: poll.timeout });
        const messages = await page.$eval(live + ' .studio-lua-output pre', n => n.textContent);
        assert.doesNotMatch(messages, /Lua timer error|Lua error:|\[ERROR\]/i);
        assert.equal(await fs.readFile(source, 'utf8'), original);
        await page.screenshot({ path: path.join(run, 'rerun.png') });
        await fs.writeFile(path.join(run, 'result.json'), JSON.stringify({
            executable: executable ?? require('electron'), manifest: 'Questie_Forever.toc', command: '/questie', button: '$tabButton_icons',
            source: 'Questie/Modules/Options/QuestieOptionsWindow.lua', line: at + 1,
            iconsTabShown: true, unsavedMarker: marker, sourceOnDiskUnchanged: true, messages,
        }, null, 2));
        console.log('PASS Questie Icons tab, source line ' + (at + 1) + ', edited callback and rerun. ' + run);
    } catch (error) {
        if (page) {
            console.error(await page.evaluate(scope => ({ status: document.querySelector(scope + ' .studio-lua-status')?.textContent,
                messages: document.querySelector(scope + ' .studio-lua-output pre')?.textContent,
                source: document.querySelector('.studio-preview-filename')?.textContent }), live).catch(() => undefined));
            await page.screenshot({ path: path.join(run, 'failure.png') }).catch(() => {});
        }
        throw error;
    } finally {
        browser?.disconnect();
        if (app.exitCode === null) app.kill();
        await exit;
        await log.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
