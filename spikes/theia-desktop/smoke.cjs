const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const puppeteer = require('puppeteer-core');

const executable = process.argv[3];
const resources = executable ? path.join(path.dirname(path.resolve(executable)), 'resources') : undefined;
const unpacked = resources && path.join(resources, 'app.asar.unpacked');
const appDirectory = unpacked && existsSync(path.join(unpacked, 'fixture')) ? unpacked
    : resources ? path.join(resources, 'app') : __dirname;
const sample = path.join(appDirectory, 'fixture', 'StudioFixture');

async function devToolsPort(profile, app) {
    const target = path.join(profile, 'DevToolsActivePort');
    for (let remaining = 120; remaining > 0; remaining--) {
        if (app.exitCode !== null) {
            throw new Error('Goblinator exited before DevTools started.');
        }
        try {
            return Number((await readFile(target, 'utf8')).split(/\r?\n/)[0]);
        } catch (error) {
            if (error.code !== 'ENOENT') {
                throw error;
            }
            await delay(250);
        }
    }
    throw new Error('Goblinator did not expose DevTools in 30 seconds.');
}

async function selectColorTheme(page, label) {
    const input = '.quick-input-widget .quick-input-box input';
    await page.keyboard.press('F1');
    await page.waitForSelector(input, { visible: true, timeout: 5000 });
    await page.keyboard.type('Color Theme');
    await page.waitForSelector('::-p-text(Preferences: Color Theme)', { visible: true, timeout: 5000 });
    await page.keyboard.press('Enter');

    const item = await page.waitForSelector('::-p-text(' + label + ')', { visible: true, timeout: 5000 });
    await item.click();
    await page.waitForSelector(input, { hidden: true, timeout: 5000 });
}

async function runLuaPreview(page, slot, polling) {
    const scope = slot === 'proposal' ? '.studio-draft .studio-lua-preview' : '.addon-studio-preview > .studio-lua-preview';
    await page.click('[data-lua-preview="' + slot + '"]');
    await page.waitForFunction(selector => document.querySelector(selector + ' .studio-lua-status')?.textContent.includes('Lua simulation'), polling, scope)
        .catch(async error => {
            console.error('Lua preview:', await page.$eval(scope, node => node.innerText));
            throw error;
        });
    return {
        click: label => page.locator(scope + ' button[data-widget-type="Button"]::-p-text(' + label + ')').click(),
        label: text => page.waitForFunction((area, text) => [...document.querySelectorAll(area + ' [data-widget-type="FontString"]')]
            .some(label => label.textContent === text), polling, scope, text),
        output: text => page.waitForFunction((area, text) =>
            document.querySelector(area + ' .studio-lua-output pre').textContent.includes(text), polling, scope, text),
        back: async () => {
            const button = await page.waitForFunction(area => [...document.querySelectorAll(area + ' button')]
                .find(value => value.textContent === 'Back to design'), polling, scope);
            await button.click();
            await page.waitForSelector(scope, { hidden: true });
        },
    };
}

async function verifyLoadAndHandler(page, polling, workspace) {
    const scope = '.addon-studio-preview > .studio-lua-preview';
    const control = scope + ' button[data-widget-type="Button"]';
    const rerun = scope + ' [data-lua-preview="reset"]';
    const back = scope + ' button::-p-text(Back to design)';
    await runLuaPreview(page, 'live', polling);
    await page.waitForSelector(control, { visible: true });
    await page.click(scope + ' button::-p-text(Find button handler)');
    await page.locator(control).click();
    await page.waitForFunction(() => document.querySelector('.studio-preview-filename').textContent === 'Preview.lua', polling);
    // The jump lands on the definition. Insert one character inside the string for a single undo step.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.sendCharacter('!');
    await page.click(rerun);
    await page.waitForSelector(control, { visible: true });
    await page.locator(control).click();
    await page.waitForFunction(selector => document.querySelector(selector)?.textContent === 'Details opened!', polling, control);
    assert.doesNotMatch(await readFile(path.join(workspace, 'Preview.lua'), 'utf8'), /Details opened!/);
    await page.click(back);
    await page.click('.studio-addon-project summary');
    await page.select('.studio-project-target', 'retail');
    await page.click('[data-lua-preview="live"]');
    await page.waitForFunction(area => {
        const status = document.querySelector(area + ' .studio-lua-status').textContent;
        return ['Retail', '12.1.7.71238', 'StudioFixture_Mainline.toc:5', 'Imports.xml:2', 'Libs/Example', 'package external']
            .every(part => status.includes(part));
    }, polling, scope);
    await page.click(scope + ' button::-p-text(Open Imports.xml:2)');
    await page.waitForFunction(() => document.querySelector('.studio-preview-filename').textContent === 'Imports.xml', polling);
    await page.keyboard.down('Shift');
    await page.keyboard.press('End');
    await page.keyboard.up('Shift');
    await page.keyboard.sendCharacter('<!-- Removed missing optional library from this fixture -->');
    await page.click(rerun);
    await page.waitForSelector(control, { visible: true });
    await page.locator(control).click();
    await page.waitForFunction(selector => document.querySelector(selector)?.textContent === 'Details opened!', polling, control);
    assert.match(await readFile(path.join(workspace, 'Imports.xml'), 'utf8'), /Script file/);
    await page.click(scope + ' button::-p-text(Find button handler)');
    await page.locator(control).click();
    await page.waitForFunction(() => document.querySelector('.studio-preview-filename').textContent === 'Preview.lua', polling);
    await page.keyboard.down('Control');
    await page.keyboard.press('z');
    await page.keyboard.up('Control');
    await page.click(rerun);
    await page.waitForSelector(control, { visible: true });
    await page.locator(control).click();
    await page.waitForFunction(selector => document.querySelector(selector)?.textContent === 'Details opened', polling, control)
        .catch(async error => {
            console.error('After handler undo:', await page.$eval(scope, node => node.innerText.slice(0, 1100)),
                await page.$$eval('.monaco-editor .view-lines', nodes => nodes.filter(node => node.getClientRects().length)
                    .map(node => node.innerText.slice(0, 500))));
            throw error;
        });
    await page.click(back);
    await page.select('.studio-project-target', 'forever');
    await page.click('.studio-addon-project summary');
    const row = await page.waitForFunction(() => [...document.querySelectorAll('#files .theia-TreeNode')]
        .find(node => node.textContent.trim() === 'StudioFixture.xml'), polling);
    await row.evaluate(node => node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })));
    await page.waitForFunction(() => document.querySelector('.studio-preview-filename').textContent === 'StudioFixture.xml', polling);
    process.stdout.write('PASS: source-linked Retail load failure, XML repair, live button handler navigation and unsaved Lua rerun.\n');
}

async function openAssistantSection(page, polling, name) {
    await page.click('.studio-llm [aria-label="Open Assistant Settings"]');
    await page.waitForSelector('#theia-main-content-panel .studio-assistant-settings-view', { visible: true });
    const button = await page.waitForFunction(label => [...document.querySelectorAll('.studio-assistant-settings-navigation button')]
        .find(button => button.textContent === label && button.getClientRects().length), polling, name);
    await button.click();
}

const chatHistorySearch = '.quick-input-widget input[placeholder="Search chat history"]';
const archivedChatSearch = '.quick-input-widget input[placeholder="Search archived chats"]';
const chatHistoryRows = '.quick-input-widget [role="option"]';

async function openChatHistory(page) {
    await page.click('.studio-llm [aria-label="Show chat history"]');
    await page.waitForSelector(chatHistorySearch, { visible: true });
}

async function selectChat(page, polling, title) {
    await openChatHistory(page);
    await page.type(chatHistorySearch, title);
    await page.waitForFunction(text => [...document.querySelectorAll('.quick-input-widget [role="option"]')]
        .find(item => item.textContent.includes(text)), polling, title);
    await page.keyboard.press('Enter');
    await page.waitForFunction(text => document.querySelector('.studio-chat-title')?.textContent === text &&
        !document.querySelector('.studio-llm-prompt')?.disabled, polling, title);
}

async function chatRowAction(page, polling, title, action) {
    const row = await page.waitForFunction(text => [...document.querySelectorAll('.quick-input-widget [role="option"]')]
        .find(item => item.textContent.includes(text)), polling, title);
    await row.hover();
    const button = await row.$('[aria-label="' + action + '"], [title="' + action + '"]');
    assert.ok(button, 'Each chat row exposes ' + action);
    await button.click();
}

async function changeChatHistoryView(page, archived) {
    const action = archived ? 'Show archived chats' : 'Show active chats';
    const button = await page.waitForSelector('.quick-input-widget :is([aria-label="' + action + '"], [title="' + action + '"])',
        { visible: true });
    await button.click();
    await page.waitForSelector(archived ? archivedChatSearch : chatHistorySearch, { visible: true });
}

async function waitForChatFirst(page, polling, title, pinned) {
    await page.waitForFunction((selector, text, pinned) => {
        const first = document.querySelector(selector)?.innerText;
        return first?.includes(text) && first.includes('Pinned ·') === pinned;
    }, polling, chatHistoryRows, title, pinned);
}

async function waitForDeletedChatToDisappear(page, polling) {
    await page.waitForFunction(() => {
        const rows = [...document.querySelectorAll('.quick-input-widget [role="option"]')]
            .filter(row => row.getClientRects().length);
        return rows.some(row => row.innerText.includes('Forever MCP notes')) &&
            rows.every(row => !row.innerText.includes('Temporary chat draft.'));
    }, polling).catch(async error => {
        console.error('Chat history after deletion:', await page.evaluate(selector => ({
            filter: document.querySelector(selector)?.value,
            title: document.querySelector('.studio-chat-title')?.textContent,
            status: document.querySelector('.studio-llm-status')?.textContent,
            rows: [...document.querySelectorAll('.quick-input-widget [role="option"]')].map(row => row.innerText),
        }), chatHistorySearch));
        throw error;
    });
}

async function manageChats(page, polling, screenshot) {
    const modal = '.dialogOverlay';
    await openChatHistory(page);
    if (screenshot) {
        const current = await page.waitForFunction(() => [...document.querySelectorAll('.quick-input-widget [role="option"]')]
            .find(item => item.textContent.includes('Check the desktop tool fixture.')), polling);
        await current.hover();
        await page.screenshot({ path: screenshot.replace(/\.png$/i, '-chat-history.png') });
    }
    await chatRowAction(page, polling, 'Check the desktop tool fixture.', 'Rename chat');
    const titleField = modal + ' input[aria-label="Chat title"]';
    await page.waitForSelector(titleField, { visible: true });
    assert.equal(await page.$eval(titleField, field => field.value), 'Check the desktop tool fixture.');
    await page.keyboard.press('Backspace');
    await page.waitForSelector(modal + ' .theia-button.main[disabled]', { visible: true });
    await page.type(titleField, 'Forever MCP notes');
    await page.keyboard.press('Enter');
    await page.waitForSelector(chatHistorySearch, { visible: true });
    assert.equal(await page.$eval('.studio-chat-title', title => title.textContent), 'Forever MCP notes');
    assert.equal(await page.$$eval('.studio-chat-turn', turns => turns.length), 4);
    assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), 'Unsent follow-up in this chat.');
    await page.keyboard.press('Escape');
    await page.waitForSelector(chatHistorySearch, { hidden: true });

    await page.click('.studio-llm [aria-label="New chat"]');
    await page.waitForFunction(() => document.querySelector('.studio-chat-title')?.textContent === 'New chat' &&
        !document.querySelector('.studio-llm-prompt')?.disabled, polling);
    await page.type('.studio-llm-prompt', 'Temporary chat draft.');
    await openChatHistory(page);
    await page.type(chatHistorySearch, 'Temporary');
    await chatRowAction(page, polling, 'Temporary chat draft.', 'Delete chat');
    await page.waitForSelector(modal + ' .theia-button.secondary', { visible: true });
    assert.match(await page.$eval(modal + ' .dialogContent', content => content.textContent), /Temporary chat draft/);
    await page.waitForFunction(selector => document.activeElement === document.querySelector(selector),
        polling, modal + ' .theia-button.secondary');
    await page.keyboard.press('Enter');
    await page.waitForSelector(chatHistorySearch, { visible: true });
    assert.equal(await page.$eval(chatHistorySearch, input => input.value), 'Temporary');
    assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), 'Temporary chat draft.');
    await chatRowAction(page, polling, 'Temporary chat draft.', 'Delete chat');
    await page.waitForSelector(modal + ' .theia-button.main', { visible: true });
    await page.click(modal + ' .theia-button.main');
    await page.waitForSelector(chatHistorySearch, { visible: true });
    assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), '');
    await waitForDeletedChatToDisappear(page, polling);
    await page.keyboard.press('Escape');
    await page.waitForSelector(chatHistorySearch, { hidden: true });
    await selectChat(page, polling, 'Forever MCP notes');
}

async function organizeChats(page, polling, screenshot) {
    await openChatHistory(page);
    await waitForChatFirst(page, polling, 'Forever MCP notes', false);
    await chatRowAction(page, polling, 'Review this widget.', 'Pin chat');
    await waitForChatFirst(page, polling, 'Review this widget.', true);
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-pinned-chats.png') });
    await chatRowAction(page, polling, 'Review this widget.', 'Unpin chat');
    await waitForChatFirst(page, polling, 'Forever MCP notes', false);
    await chatRowAction(page, polling, 'Review this widget.', 'Pin chat');
    await waitForChatFirst(page, polling, 'Review this widget.', true);

    await chatRowAction(page, polling, 'Forever MCP notes', 'Archive chat');
    await page.waitForSelector(chatHistorySearch, { visible: true });
    assert.equal(await page.$eval('.studio-chat-title', title => title.textContent), 'New chat');
    assert.equal(await page.$$eval('.studio-chat-turn', turns => turns.length), 0);
    assert.equal(await page.$$eval(chatHistoryRows, rows => rows.some(row => row.innerText.includes('Forever MCP notes'))), false);
    await changeChatHistoryView(page, true);
    await waitForChatFirst(page, polling, 'Forever MCP notes', false);
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-archived-chats.png') });
    await chatRowAction(page, polling, 'Forever MCP notes', 'Restore chat');
    await page.waitForFunction(() => document.querySelector('.quick-input-widget')?.innerText.includes('No archived chats.'), polling);
    await changeChatHistoryView(page, false);
    await page.keyboard.press('Escape');
    await page.waitForSelector(chatHistorySearch, { hidden: true });
    await selectChat(page, polling, 'Forever MCP notes');
    assert.equal(await page.$$eval('.studio-chat-turn', turns => turns.length), 4);
    assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), 'Unsent follow-up in this chat.');

    await page.click('.studio-llm [aria-label="New chat"]');
    await page.waitForFunction(() => document.querySelector('.studio-chat-title')?.textContent === 'New chat' &&
        !document.querySelector('.studio-llm-prompt')?.disabled, polling);
    await page.type('.studio-llm-prompt', 'Archived draft for restart.');
    await openChatHistory(page);
    await chatRowAction(page, polling, 'Archived draft for restart.', 'Archive chat');
    await page.waitForSelector(chatHistorySearch, { visible: true });
    await page.keyboard.press('Escape');
    await page.waitForSelector(chatHistorySearch, { hidden: true });
    await selectChat(page, polling, 'Forever MCP notes');
}

async function verifyExistingAddon(page, polling, screenshot, folder, proposed, requests, selectButton, reviewButton) {
    const xml = path.join(folder, 'QuestNotes.xml');
    const lua = path.join(folder, 'QuestNotes.lua');
    const marker = '<!-- Unsaved context marker -->';
    const control = async key => {
        await page.keyboard.down('Control');
        await page.keyboard.press(key);
        await page.keyboard.up('Control');
    };
    await page.locator('.monaco-editor .view-line').click();
    await control('Home');
    await page.keyboard.sendCharacter(marker);
    await page.keyboard.press('Enter');
    await mkdir(path.join(folder, 'Modules'));
    await writeFile(path.join(folder, 'Modules', 'LocalOnly.lua'), 'local private = "DO_NOT_SHARE"');
    await page.click('[data-llm="open"]');
    await page.waitForSelector('.studio-llm', { visible: true });
    await openAssistantSection(page, polling, 'Task');
    await selectButton('Edit existing addon');
    const labels = '.studio-existing-list label';
    await page.waitForFunction(selector => [...document.querySelectorAll(selector)].some(label =>
        label.textContent === 'Modules/LocalOnly.lua'), polling, labels);
    const files = await page.$$eval(labels, labels => labels.map(label => [label.textContent, label.querySelector('input').checked]));
    assert.deepEqual(files, [['QuestNotes.xml', false], ['Modules/LocalOnly.lua', false], ['QuestNotes.lua', false]]);
    for (const name of ['QuestNotes.xml', 'QuestNotes.lua']) {
        const label = await page.waitForFunction((selector, value) =>
            [...document.querySelectorAll(selector)].find(item => item.textContent === value), polling, labels, name);
        await label.click();
    }
    await page.$eval('.studio-llm-prompt', input => { input.value = 'Rename the button and update the message.'; });
    const review = '.studio-draft';
    const visibleDraft = () => page.waitForFunction(() => {
        const review = document.querySelector('.studio-draft');
        return review?.getClientRects().length && review.querySelector('.studio-draft-status').textContent.startsWith('Review each diff');
    }, polling);
    await selectButton('Propose edits');
    await visibleDraft();
    const provider = JSON.parse(requests.at(-1).payload.messages[1].content);
    assert.deepEqual(provider.files.map(file => file.path), ['QuestNotes.xml', 'QuestNotes.lua']);
    assert.match(provider.files[0].content, /Unsaved context marker/);
    assert.doesNotMatch(JSON.stringify(provider), /DO_NOT_SHARE/);
    await page.waitForFunction(() => document.querySelector('.studio-draft [data-widget-type="Button"]')?.textContent === 'Next objective', polling);
    assert.match(await page.$eval(review + ' .studio-diff-removed', line => line.textContent), /Next task/);
    assert.match(await page.$eval(review + ' .studio-diff-added', line => line.textContent), /Next objective/);
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-existing.png') });
    const proposedRuntime = await runLuaPreview(page, 'proposal', polling);
    await proposedRuntime.click('Next objective');
    await proposedRuntime.output('Objective ready!');
    assert.equal(await readFile(lua, 'utf8'), proposed.lua + '\n');
    await proposedRuntime.back();
    await page.setViewport({ width: 900, height: 700 });
    await page.waitForFunction(() => {
        const body = document.querySelector('.studio-draft-body');
        const review = body.closest('.studio-draft');
        return getComputedStyle(body).gridTemplateColumns.split(' ').length === 1 &&
            review.scrollWidth <= review.clientWidth + 1;
    }, polling);
    await page.setViewport({ width: 1440, height: 900 });
    await reviewButton('QuestNotes.lua');
    assert.match(await page.$eval(review + ' .studio-diff-added', line => line.textContent), /Objective ready/);
    assert.equal(await readFile(xml, 'utf8'), proposed.xml + '\n');
    assert.equal(await readFile(lua, 'utf8'), proposed.lua + '\n');
    await reviewButton('Discard proposal');
    await page.waitForSelector(review, { hidden: true });
    await page.waitForSelector('.studio-llm', { visible: true });

    await selectButton('Propose edits');
    await visibleDraft();
    const external = proposed.lua + '\n-- edited outside the IDE\n';
    await writeFile(lua, external);
    await reviewButton('Approve and apply edits');
    await page.waitForFunction(() => document.querySelector('.studio-draft-status').textContent.includes('changed since generation'), polling);
    assert.equal(await readFile(xml, 'utf8'), proposed.xml + '\n');
    assert.equal(await readFile(lua, 'utf8'), external);
    await reviewButton('Discard proposal');
    await page.waitForSelector(review, { hidden: true });
    await page.waitForSelector('.studio-llm', { visible: true });

    await selectButton('Propose edits');
    await visibleDraft();
    const beforeApproval = requests.length;
    await reviewButton('Approve and apply edits');
    await page.waitForFunction(() => document.querySelector('.studio-draft-status')?.textContent.startsWith('Applied edits to 2 editors'), polling)
        .catch(async error => {
            console.error('Apply status:', await page.$eval('.studio-draft-status', status => status.textContent));
            throw error;
        });
    const liveButton = label => page.waitForFunction(text =>
        document.querySelector('.addon-studio-preview [data-widget-type="Button"]')?.textContent === text, polling, label)
        .catch(async error => {
            console.error('Live View:', await page.evaluate(() => ({
                filename: document.querySelector('.studio-preview-filename')?.textContent,
                status: document.querySelector('.studio-draft-status')?.textContent,
                canvas: document.querySelector('.addon-studio-preview [data-widget-type="Button"]')?.textContent,
                visibleEditor: [...document.querySelectorAll('.monaco-editor .view-lines')]
                    .find(code => code.offsetWidth > 0 && code.offsetHeight > 0)?.textContent?.slice(0, 500),
            })));
            throw error;
        });
    await liveButton('Next objective');
    assert.equal(requests.length, beforeApproval);
    assert.equal(await readFile(xml, 'utf8'), proposed.xml + '\n');
    assert.equal(await readFile(lua, 'utf8'), external);

    await page.locator('.monaco-editor .view-line').click();
    await control('z');
    await liveButton('Next task');
    const focusFile = async name => {
        const tab = await page.waitForFunction(value => [...document.querySelectorAll('.lm-TabBar-tabLabel')]
            .find(item => item.textContent.trim() === value && item.getClientRects().length), polling, name);
        await tab.click();
    };
    await focusFile('QuestNotes.lua');
    const activeCode = text => page.waitForFunction(value => [...document.querySelectorAll('.monaco-editor .view-lines')]
        .some(code => code.offsetWidth > 0 && code.offsetHeight > 0 && code.textContent.replaceAll('\u00a0', ' ').includes(value)), polling, text);
    await activeCode('Next task ready!');
    await page.locator('.monaco-editor .view-line').click();
    await control('y');
    await activeCode('Objective ready!');
    await focusFile('QuestNotes.xml');
    await liveButton('Next objective');
    await page.click('[data-llm="open"]');
    await page.waitForSelector('.studio-llm', { visible: true });
    await openAssistantSection(page, polling, 'Task');
    const xmlSelection = await page.waitForFunction(selector =>
        [...document.querySelectorAll(selector)].find(item => item.textContent === 'QuestNotes.xml'), polling, labels);
    await xmlSelection.click();
    await page.$eval('.studio-llm-prompt', input => { input.value = 'Update only Lua.'; });
    await selectButton('Propose edits');
    await visibleDraft();
    assert.deepEqual(JSON.parse(requests.at(-1).payload.messages[1].content).files.map(file => file.path), ['QuestNotes.lua']);
    assert.match(await page.$eval(review + ' .studio-draft-note', note => note.textContent), /Current layout \(Lua-only edits\)/);
    assert.equal(await page.$eval(review + ' [data-widget-type="Button"]', button => button.textContent), 'Next objective');
    assert.match(await page.$eval(review + ' .studio-diff-added', line => line.textContent), /Objective updated/);
    await reviewButton('Discard proposal');
    await page.waitForSelector(review, { hidden: true });
    await page.waitForSelector('.studio-llm', { visible: true });
}

async function verifyAssistantSettings(page, polling, screenshot, requests, mockEndpoint, selectButton, waitForChat) {
    let setup;
    let editor;
    const context = '.studio-assistant-context';
    const profile = '.studio-assistant-connection-options select[aria-label="Saved provider"]';
    const setValue = (selector, value) => page.$eval(selector, (input, text) => { input.value = text; }, value);
    const selectOption = async (selector, label, suffix = '') => {
        const value = await page.$eval(selector, (select, text) => [...select.options].find(option => option.textContent === text)?.value,
            label + suffix);
        assert.ok(value, 'Saved option ' + label + ' should be available.');
        await page.select(selector, value);
    };
    const setupStatus = text => page.waitForFunction((selector, text) =>
        document.querySelector(selector + ' .studio-assistant-config-status')?.textContent.includes(text), polling, setup, text);
    const create = async (type, name, fields) => {
        const group = ['provider', 'mcp'].includes(type) ? type : 'agent';
        const section = { provider: 'Connection', mcp: 'Tools & MCP', agent: 'Guidance' }[group];
        await openAssistantSection(page, polling, section);
        setup = `.studio-assistant-settings-panel[data-setting-group="${group}"]`;
        editor = setup + ' .studio-assistant-config-editor';
        if (group === 'agent') await page.click(setup + ` [data-library-category="${type}"]`);
        await selectButton(group === 'agent' ? 'New custom entry' : 'New setting');
        await setValue(editor + ' input[type=text]', name);
        await fields();
        await selectButton('Save setting');
        await setupStatus('Setting saved.');
    };

    await openAssistantSection(page, polling, 'Task');
    await selectButton('Ask a question');
    await page.click('.studio-llm [aria-label="New chat"]');
    await waitForChat(0);
    await openAssistantSection(page, polling, 'Guidance');
    await page.click('[data-library-category="skill"]');
    await page.type('input[aria-label="Filter guidance"]', 'combat');
    await page.select('select[aria-label="Guidance entries"]', 'builtin:restricted');
    assert.match(await page.$eval('[data-setting-group="agent"] .studio-library-instructions', entry => entry.textContent), /Keep restricted values opaque/);
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-assistant-guidance.png') });
    await selectButton('Customize a copy');
    assert.match(await page.$eval('[data-setting-group="agent"] .studio-assistant-config-editor input', entry => entry.value), /\(copy\)/);
    await create('provider', 'Fixture provider', async () => {
        await setValue(editor + ' input[type=url]', mockEndpoint);
        await setValue(editor + ' label:last-child input', 'saved-fixture-model');
    });
    await create('agent', 'Fixture reviewer', async () => {
        await page.select(editor + ' select[aria-label="Agent mode"]', 'ask');
        await setValue(editor + ' textarea', 'FIXTURE_AGENT Review the addon API evidence.');
    });
    await create('rule', 'Fixture Lua rule', async () => {
        await page.$eval(editor + ' select[aria-label="Setting scope"]', select => { select.selectedIndex = 1; });
        await setValue(editor + ' textarea', 'FIXTURE_RULE Use Lua 5.1.');
    });
    await create('skill', 'Fixture skill', () => setValue(editor + ' textarea', 'FIXTURE_SKILL Inspect the fixture result.'));
    await create('prompt', 'Fixture prompt', () => setValue(editor + ' textarea', 'Check the desktop tool fixture.'));
    await create('mcp', 'Fixture MCP', async () => {
        await page.select(editor + ' select[aria-label="MCP transport"]', 'stdio');
        await page.$eval(editor, (area, command) => {
            [...area.querySelectorAll('label')].find(label => label.textContent === 'Executable path').querySelector('input').value = command;
        }, process.execPath);
        await setValue(editor + ' textarea[aria-label="Executable arguments"]', path.join(__dirname, 'tests', 'fixtures', 'assistant-mcp.cjs') + '\n950');
    });
    await selectButton('Inspect saved server');
    await setupStatus('2 tools found.');
    assert.equal(await page.$$eval('.studio-built-in-tools dt', tools => tools.length), 10);
    await page.click(editor + ' .studio-assistant-discovered label:first-child input');
    await selectButton('Save setting');
    await setupStatus('Setting saved.');
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-assistant-settings.png') });
    await openAssistantSection(page, polling, 'Connection');
    await selectOption(profile, 'Fixture provider');
    await openAssistantSection(page, polling, 'Task');
    await selectOption('.studio-assistant-controls select[aria-label="Assistant agent"]', 'Fixture reviewer');
    await selectOption('.studio-assistant-controls select[aria-label="Saved prompt"]', 'Fixture prompt');
    await setValue('.studio-llm-prompt', '');
    await selectButton('Use prompt');
    assert.equal(await page.$eval('.studio-llm-prompt', input => input.value), 'Check the desktop tool fixture.');
    await page.click(context + ' .studio-assistant-skills summary');
    await page.$eval(context + ' .studio-assistant-skills', area => [...area.querySelectorAll('label')]
        .find(label => label.textContent.includes('Fixture skill')).querySelector('input').click());
    await page.$eval(context + ' .studio-assistant-skills input[value="builtin:settings"]', input => input.click());
    await selectOption(context + ' select[aria-label="MCP server for next request"]', 'Fixture MCP');
    await page.$eval(context, area => [...area.querySelectorAll('label')].find(label =>
        label.textContent.includes('Allow this server')).querySelector('input').click());
    await page.$eval('.studio-llm-attach input', input => { input.checked = false; });
    const before = requests.length;
    await selectButton('Send');
    await page.waitForSelector('.studio-live-tools [data-tool-state="running"]', { visible: true });
    assert.match(await page.$eval('.studio-live-tools', element => element.textContent), /Fixture MCP · fixture_lookup.*Running/);
    await page.waitForSelector('.studio-live-tools [data-tool-state="completed"]', { visible: true });
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-tool-activity.png') });
    await waitForChat(1);
    assert.equal(requests[before].payload.model, 'saved-fixture-model');
    assert.match(requests[before].payload.messages[0].content, /FIXTURE_AGENT.*FIXTURE_RULE.*FIXTURE_SKILL/s);
    assert.match(requests[before].payload.messages[0].content, /\[skill: Settings, SavedVariables and localization\]/);
    assert.deepEqual(requests[before].payload.tools?.map(tool => tool.function.name), ['mcp_fixture_lookup']);
    assert.equal(requests[before].payload.stream, true);
    assert.equal(requests.length, before + 2);
    assert.match(requests.at(-1).payload.messages.at(-1).content, /Fixture result · Desktop/);
    assert.match(await page.$eval('.studio-llm .studio-assistant-activity', panel => panel.textContent), /Fixture MCP · fixture_lookup · completed/);
    assert.equal(await page.$eval('.studio-llm-response', element => element.textContent.trim()), 'Desktop MCP result received.');
    await setValue('.studio-llm-prompt', 'Follow up on the result.');
    await selectButton('Send');
    await waitForChat(2);
    assert.equal(requests.at(-1).payload.tools, undefined);
    assert.ok(requests.at(-1).payload.messages.some(message => message.role === 'assistant' && message.content === 'Desktop MCP result received.'));
    assert.equal(await page.$$eval('.studio-chat-turn', turns => turns.length), 2);

    await setValue('.studio-llm-prompt', 'Pause the streamed reply.');
    await selectButton('Send');
    await page.waitForFunction(() => document.querySelector('.studio-llm-response[aria-busy="true"] strong')?.textContent === 'Partial preview', polling);
    await selectButton('Stop request');
    await waitForChat(3);
    assert.equal(await page.$eval('.studio-llm-response strong', reply => reply.textContent), 'Partial preview');
    assert.match(await page.$eval('.studio-llm-status', status => status.textContent), /stopped/i);

    await setValue('.studio-llm-prompt', 'Continue after stopping.');
    await selectButton('Send');
    await waitForChat(4);
    assert.doesNotMatch(JSON.stringify(requests.at(-1).payload.messages), /Pause the streamed reply\.|Partial preview/);
}

async function verifyLlm(page, polling, screenshot, workspace) {
    const originalEntries = (await readdir(workspace)).sort();
    const requests = [];
    let finishChatStream;
    const chatStream = new Promise(resolve => { finishChatStream = resolve; });
    const sse = (response, delta, finish_reason = null) => {
        response.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n');
    };
    const proposed = {
        summary: 'A small checklist panel with a button that announces the next task.',
        xml: [
            '<Ui xmlns="http://www.blizzard.com/wow/ui/">',
            '    <Frame name="QuestNotes" parent="UIParent" inherits="BasicFrameTemplateWithInset">',
            '        <Size x="244" y="150"/>',
            '        <Anchors><Anchor point="CENTER"/></Anchors>',
            '        <Frames>',
            '            <Button name="QuestNotesNext" inherits="UIPanelButtonTemplate" text="Next task">',
            '                <Size x="108" y="30"/>',
            '                <Anchors><Anchor point="CENTER" y="-18"/></Anchors>',
            '                <Scripts><OnClick function="QuestNotes_Announce"/></Scripts>',
            '            </Button>',
            '        </Frames>',
            '        <Scripts><OnLoad function="QuestNotes_Load"/></Scripts>',
            '    </Frame>',
            '</Ui>',
        ].join('\n'),
        lua: [
            'function QuestNotes_Load(self)',
            '    if self.TitleText then self.TitleText:SetText("Quest Notes") end',
            'end',
            '',
            'function QuestNotes_Announce(self)',
            '    print("Next task ready!")',
            'end',
            '',
            'local addonName = ...',
            'local events = CreateFrame("Frame")',
            'events:RegisterEvent("ADDON_LOADED")',
            'events:SetScript("OnEvent", function(_, _, name)',
            '    if name == addonName then print("Forever fixture initialized", GetBuildInfo()) end',
            'end)',
            '',
            'local panel = CreateFrame("Frame", "LuaCounter", UIParent)',
            'panel:SetSize(240, 100)',
            'panel:SetPoint("CENTER", 0, -132)',
            'local label = panel:CreateFontString()',
            'label:SetPoint("CENTER", 0, 4)',
            'label:SetText("Lua taps 0")',
            'local button = CreateFrame("Button", "LuaTap", panel, "UIPanelButtonTemplate")',
            'button:SetSize(120, 24)',
            'button:SetPoint("BOTTOM", 0, 8)',
            'button:SetText("Count taps")',
            'local count = 0',
            'button:SetScript("OnClick", function()',
            '    count = count + 1',
            '    label:SetText("Lua taps " .. count)',
            '    print("Lua counter updated")',
            'end)',
        ].join('\n'),
        savedVariables: ['QuestNotesDB'],
    };
    const server = require('node:http').createServer(async (request, response) => {
        let data = '';
        for await (const chunk of request) data += chunk;
        const payload = JSON.parse(data);
        requests.push({ requestPath: request.url, auth: request.headers.authorization, payload });
        if (payload.stream && payload.messages.at(-1).content === 'Pause the streamed reply.') {
            response.setHeader('Content-Type', 'text/event-stream');
            sse(response, { content: '**Partial preview**' });
            return;
        }
        if (requests.length === 2 && payload.stream && payload.messages.at(-1).content === 'Review this widget.') {
            response.setHeader('Content-Type', 'text/event-stream');
            sse(response, { content: '**Streaming review**\n\n' });
            await chatStream;
            sse(response, { content: 'Use Lua for the callback.\n\n```lua\nlocal ready = true\n```\n\n- Verify the event.' });
            sse(response, {}, 'stop');
            response.end('data: [DONE]\n\n');
            return;
        }
        response.setHeader('Content-Type', 'application/json');
        const edits = {
            summary: 'Renames the button and updates its Lua message.',
            files: [
                { path: 'QuestNotes.xml', edits: [{ before: 'text="Next task"', after: 'text="Next objective"' }] },
                { path: 'QuestNotes.lua', edits: [{ before: 'print("Next task ready!")', after: 'print("Objective ready!")' }] },
            ],
        };
        let content = 'Fixture model reply.';
        if (payload.max_tokens === 6500) {
            content = JSON.stringify(payload.messages[0].content.startsWith('Propose narrow changes') ? edits : proposed);
            if (payload.messages[1].content.includes('Update only Lua.')) {
                content = JSON.stringify({
                    summary: 'Updates the Lua message.',
                    files: [{ path: 'QuestNotes.lua', edits: [{ before: 'Objective ready!', after: 'Objective updated!' }] }],
                });
            }
        }
        if (payload.messages.some(message => message.content === 'Check the desktop tool fixture.')) {
            if (payload.messages.at(-1).role === 'tool') {
                await delay(950);
                content = 'Desktop MCP result received.';
            }
            else if (payload.tools?.length) {
                response.setHeader('Content-Type', 'text/event-stream');
                sse(response, { tool_calls: [{ index: 0, id: 'desktop_mcp_call', type: 'function',
                    function: { name: 'mcp_fixture_lookup', arguments: '{"label":"Desk' } }] });
                sse(response, { tool_calls: [{ index: 0, function: { arguments: 'top"}' } }] });
                sse(response, {}, 'tool_calls');
                response.end('data: [DONE]\n\n');
                return;
            }
        }
        response.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const activity = '#theia-left-content-panel [id="shell-tab-addon-studio.llm-assistant"]';
        await page.waitForSelector(activity, { visible: true });
        await page.click(activity);
        const panel = '.studio-llm';
        const waitForChat = count => page.waitForFunction(expected =>
            document.querySelectorAll('.studio-chat-turn').length === expected &&
            !document.querySelector('.studio-chat-send').disabled, polling, count);
        const selectButton = async text => {
            const item = await page.waitForFunction(label => [...document.querySelectorAll('.studio-llm button, .studio-assistant-settings-view button')]
                .find(button => button.textContent === label && !button.disabled && button.getClientRects().length), polling, text);
            await item.evaluate(button => button.click());
        };
        await page.waitForSelector('#theia-left-content-panel ' + panel, { visible: true });
        await page.waitForSelector('.addon-studio-preview', { visible: true });
        assert.equal(await page.$('#theia-bottom-content-panel ' + panel), null);
        assert.equal(await page.$(panel + ' select, ' + panel + ' input, ' + panel + ' .studio-api-lookup'), null);
        assert.ok(await page.$(panel + ' .studio-chat-composer textarea'));
        await page.waitForSelector('.studio-chat-earlier', { hidden: true });
        await openAssistantSection(page, polling, 'Task');
        await page.select('.studio-llm-project select', 'forever');
        await openAssistantSection(page, polling, 'WoW Reference');
        await page.type('.studio-api-lookup input', 'ADDON_LOADED');
        await selectButton('Look up API');
        const lookup = '.studio-api-lookup .studio-api-evidence';
        await page.waitForSelector(lookup + ' a', { visible: true });
        assert.match(await page.$eval(lookup, evidence => evidence.textContent), /1\.60\.1\.71139.*ADDON_LOADED.*containsBindings/s);
        assert.match(await page.$eval(lookup + ' a', source => source.href), /d9c22e32cb240afb82bb2ecefbb78ef935333f59/);
        await selectButton('Compare exact symbol');
        await page.waitForSelector('a[href*="b440d809126599ab29ce7a85cb4be18266d48883"][aria-label="View source for ADDON_LOADED"]', { visible: true });
        await page.type('input[aria-label="Search development guides"]', 'SavedVariables');
        await selectButton('Search guides');
        await page.waitForFunction(() => document.querySelector('.studio-guide-results')?.textContent.includes('Settings, SavedVariables and localization'), polling);
        if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-wow-reference.png') });
        assert.equal(requests.length, 0, 'API lookup runs before configuring a model.');
        await openAssistantSection(page, polling, 'Connection');
        const connection = '.studio-assistant-connection-options';
        await page.$eval(connection + ' input[type=url]', (input, port) => { input.value = 'http://127.0.0.1:' + port + '/v1'; }, server.address().port);
        await page.type(connection + ' input[type=text]', 'fixture-model');
        await page.type(connection + ' input[type=password]', 'fixture-token');
        await selectButton('Test connection');
        await page.waitForFunction(() => document.querySelector('.studio-llm-connection-status').textContent.includes('Connection verified'), polling);
        assert.equal(requests[0].requestPath, '/v1/chat/completions');
        assert.equal(requests[0].auth, 'Bearer fixture-token');
        assert.equal(requests[0].payload.messages[0].content, 'Reply with OK.');

        await page.type('.studio-llm-prompt', 'Review this widget.');
        await selectButton('Send');
        const streaming = '.studio-llm-response[aria-busy="true"] strong';
        await page.waitForSelector(streaming, { visible: true });
        assert.equal(await page.$eval(streaming, reply => reply.textContent), 'Streaming review');
        await page.waitForSelector('.studio-chat-actions button:not([hidden])', { visible: true });
        assert.equal(await page.$eval('.studio-chat-actions button:not([hidden])', button => button.textContent), 'Stop request');
        finishChatStream();
        await waitForChat(1);
        assert.equal(requests[1].payload.messages.at(-1).content, 'Review this widget.');
        assert.equal(requests[1].payload.stream, true);
        assert.match(requests[1].payload.messages[0].content, /ADDON_LOADED.*containsBindings/);
        assert.equal(await page.$eval('.studio-llm-response code.language-lua .hljs-keyword', token => token.textContent), 'local');
        assert.equal(await page.$eval('.studio-llm-response li', item => item.textContent), 'Verify the event.');
        await openAssistantSection(page, polling, 'Task');
        assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), '');
        await page.type('.studio-llm-prompt', 'Review this widget.');
        await page.click('.studio-llm-attach input');
        await selectButton('Send');
        await waitForChat(2);
        const attachment = requests[2].payload.messages.at(-1).content;
        assert.match(attachment, /<CheckButton[\s\S]*<\/CheckButton>/);
        assert.doesNotMatch(attachment, /<Ui\b|<FontString\b/);

        if (screenshot) {
            const tab = await page.waitForFunction(() => [...document.querySelectorAll('.lm-TabBar-tabLabel')]
                .find(item => item.textContent.trim() === 'StudioFixture.xml'), polling);
            await tab.click();
            await page.$eval('.studio-llm-response', reply => reply.scrollIntoView({ block: 'nearest' }));
            await page.screenshot({ path: screenshot.replace(/\.png$/i, '-llm.png') });
        }
        await openAssistantSection(page, polling, 'Task');
        await selectButton('Build an addon');
        await page.waitForSelector(panel + ' [aria-label="Show chat history"]', { hidden: true });
        await page.type('.studio-llm-project input', 'QuestNotes');
        await page.select('.studio-llm-project select', 'forever');
        await page.$eval('.studio-llm-prompt', input => { input.value = 'Make a quest checklist with a Next task button.'; });
        const proposal = '.studio-draft';
        const draftFolder = path.join(workspace, 'QuestNotes');
        await selectButton('Generate proposal');
        await page.waitForSelector(proposal + ' [data-widget-type="Button"]', { visible: true });
        assert.equal(requests[3].payload.messages[1].content, 'Make a quest checklist with a Next task button.');
        assert.match(requests[3].payload.messages[0].content, /QuestNotes.*Forever.*16001/);
        assert.match(requests[3].payload.messages[0].content, /ADDON_LOADED.*containsBindings/);
        assert.doesNotMatch(JSON.stringify(requests[3].payload.messages), /StudioFixture|fixture-token|CheckButton name=/);
        assert.deepEqual((await readdir(workspace)).sort(), originalEntries, 'Drafting leaves workspace files untouched.');
        await assert.rejects(stat(draftFolder), { code: 'ENOENT' });
        assert.equal(await page.$eval(proposal + ' [data-widget-type="Button"]', button => button.textContent), 'Next task');
        assert.equal(await page.$eval(proposal + ' pre', code => code.textContent), proposed.xml + '\n');
        await page.click(proposal + ' .studio-draft-header .studio-api-evidence summary');
        assert.match(await page.$eval(proposal + ' .studio-draft-header .studio-api-evidence', evidence => evidence.textContent),
            /ADDON_LOADED.*QuestNotes\.lua:11/s);
        await page.click(proposal + ' .studio-draft-header .studio-api-evidence summary');

        const reviewButton = async label => {
            const selected = await page.waitForFunction(text => [...document.querySelectorAll('.studio-draft button')]
                .find(button => button.textContent === text && !button.disabled), polling, label);
            await selected.evaluate(button => button.click());
        };
        await reviewButton('+ QuestNotes.lua');
        assert.equal(await page.$eval(proposal + ' pre', code => code.textContent), proposed.lua + '\n');
        if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-proposal.png') });
        const newRuntime = await runLuaPreview(page, 'proposal', polling);
        await newRuntime.label('Lua taps 0');
        await newRuntime.output('Forever fixture initialized');
        await newRuntime.output('71139');
        const previewEvidence = proposal + ' .studio-lua-preview .studio-api-evidence';
        await page.click(previewEvidence + ' summary');
        await page.waitForSelector(previewEvidence + ' a', { visible: true });
        assert.match(await page.$eval(previewEvidence, evidence => evidence.textContent), /ADDON_LOADED.*QuestNotes\.lua:11/s);
        await page.click(previewEvidence + ' summary');
        await newRuntime.click('Count taps');
        await newRuntime.label('Lua taps 1');
        await newRuntime.output('Lua counter updated');
        if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-lua-run.png') });
        await page.setViewport({ width: 900, height: 700 });
        const previewZoom = proposal + ' select[aria-label="Proposed layout zoom"]';
        await page.select(previewZoom, '0.5');
        await page.waitForFunction(() => {
            const active = document.querySelector('.studio-draft .studio-lua-preview');
            const scene = active.querySelector('.addon-studio-preview-canvas').getBoundingClientRect();
            const button = [...active.querySelectorAll('button[data-widget-type="Button"]')]
                .find(widget => widget.textContent === 'Count taps').getBoundingClientRect();
            return button.top >= scene.top && button.bottom <= scene.bottom &&
                button.left >= scene.left && button.right <= scene.right;
        }, polling);
        await page.setViewport({ width: 1440, height: 900 });
        await page.select(previewZoom, '1');
        await page.click(proposal + ' [data-lua-preview="reset"]');
        await newRuntime.label('Lua taps 0');
        await assert.rejects(stat(draftFolder), { code: 'ENOENT' });
        await newRuntime.back();
        await reviewButton('Discard proposal');
        await page.waitForSelector(proposal, { hidden: true });
        await page.waitForSelector(panel, { visible: true });
        await assert.rejects(stat(draftFolder), { code: 'ENOENT' });

        await selectButton('Generate proposal');
        await page.waitForSelector(proposal + ' [data-widget-type="Button"]', { visible: true });
        await reviewButton('+ QuestNotes.toc');
        const reviewedToc = await page.$eval(proposal + ' pre', code => code.textContent);
        assert.match(reviewedToc, /## Interface: 16001/);
        assert.match(reviewedToc, /QuestNotes\.lua\nQuestNotes\.xml/);
        await reviewButton('Approve and create files');
        await page.waitForFunction(() => document.querySelector('.studio-draft-status')?.textContent.startsWith('Created 3 addon files'), polling);
        assert.deepEqual((await readdir(draftFolder)).sort(), ['QuestNotes.lua', 'QuestNotes.toc', 'QuestNotes.xml']);
        assert.equal(await readFile(path.join(draftFolder, 'QuestNotes.lua'), 'utf8'), proposed.lua + '\n');
        assert.equal(await readFile(path.join(draftFolder, 'QuestNotes.xml'), 'utf8'), proposed.xml + '\n');
        assert.equal(await readFile(path.join(draftFolder, 'QuestNotes.toc'), 'utf8'), reviewedToc);
        assert.equal(requests.length, 5, 'Approval writes the reviewed draft without another model request.');
        await page.waitForFunction(() => document.querySelector('.studio-preview-filename').textContent === 'QuestNotes.xml' &&
            document.querySelector('.studio-project-target').value === 'forever', polling);
        const liveRuntime = await runLuaPreview(page, 'live', polling);
        await liveRuntime.label('Lua taps 0');
        await liveRuntime.output('Forever fixture initialized');
        await liveRuntime.click('Count taps');
        await liveRuntime.label('Lua taps 1');
        await liveRuntime.back();
        await verifyExistingAddon(page, polling, screenshot, draftFolder, proposed, requests, selectButton, reviewButton);
        await verifyAssistantSettings(page, polling, screenshot, requests, 'http://127.0.0.1:' + server.address().port + '/v1', selectButton, waitForChat);
        await openAssistantSection(page, polling, 'Connection');
        const key = '.studio-assistant-connection-options input[type=password]';
        await page.type(key, 'close-and-reopen-fixture-key');
        await page.type('.studio-llm-prompt', 'Unsent follow-up in this chat.');
        const closeSettings = await page.waitForFunction(() => [...document.querySelectorAll('.lm-TabBar-tabLabel')]
            .find(label => label.textContent === 'Assistant Settings')?.closest('.lm-TabBar-tab').querySelector('.lm-TabBar-tabCloseIcon'), polling);
        await closeSettings.click();
        await page.waitForSelector('.studio-assistant-settings-view', { hidden: true });
        assert.equal(await page.$$eval('.studio-chat-turn', items => items.length), 4);
        assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), 'Unsent follow-up in this chat.');
        await openAssistantSection(page, polling, 'Connection');
        assert.equal(await page.$eval(key, input => input.value), 'close-and-reopen-fixture-key');
        await selectButton('Disconnect');
        assert.equal(await page.$eval(key, input => input.value), '');
        await selectChat(page, polling, 'Review this widget.');
        await waitForChat(2);
        assert.equal(await page.$eval('.studio-chat-turn code.language-lua .hljs-keyword', token => token.textContent), 'local');
        assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), '');
        await selectChat(page, polling, 'Check the desktop tool fixture.');
        await waitForChat(4);
        assert.equal(await page.$eval('.studio-llm-prompt', prompt => prompt.value), 'Unsent follow-up in this chat.');
        await manageChats(page, polling, screenshot);
        await organizeChats(page, polling, screenshot);
        await page.type(key, 'restart-only-fixture-key');
    } finally {
        finishChatStream();
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
}

async function verifyRestartedChats(page, polling) {
    const activity = '#theia-left-content-panel [id="shell-tab-addon-studio.llm-assistant"]';
    await page.waitForSelector(activity, { visible: true });
    if (!await page.$eval('.studio-llm', panel => panel.getClientRects().length > 0)) await page.click(activity);
    await page.waitForFunction(() => document.querySelector('.studio-llm-prompt')?.value === 'Unsent follow-up after restart.', polling);
    assert.equal(await page.$eval('.studio-chat-title', title => title.textContent), 'Forever MCP notes');
    assert.equal(await page.$$eval('.studio-chat-turn', items => items.length), 4);
    assert.match(await page.$eval('.studio-chat-interrupted', badge => badge.parentElement.textContent), /Partial preview.*Interrupted/s);
    await selectChat(page, polling, 'Review this widget.');
    assert.equal(await page.$$eval('.studio-chat-turn', items => items.length), 2);
    assert.equal(await page.$eval('.studio-chat-turn code.language-lua .hljs-keyword', token => token.textContent), 'local');
    await openChatHistory(page);
    await waitForDeletedChatToDisappear(page, polling);
    await waitForChatFirst(page, polling, 'Review this widget.', true);
    assert.equal(await page.$$eval(chatHistoryRows, rows => rows.some(row => row.innerText.includes('Archived draft for restart.'))), false);
    await changeChatHistoryView(page, true);
    await page.type(archivedChatSearch, 'Archived draft');
    await waitForChatFirst(page, polling, 'Archived draft for restart.', false);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.studio-llm-prompt')?.value === 'Archived draft for restart.', polling);
    await selectChat(page, polling, 'Forever MCP notes');

    let payload;
    const server = require('node:http').createServer(async (request, response) => {
        let data = '';
        for await (const chunk of request) data += chunk;
        payload = JSON.parse(data);
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ choices: [{ message: { content: 'Resumed the saved conversation.' } }] }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        await openAssistantSection(page, polling, 'Connection');
        const connection = '.studio-assistant-connection-options';
        assert.equal(await page.$eval(connection + ' input[type=password]', input => input.value), '');
        await page.$eval(connection + ' input[type=url]', (input, port) => { input.value = 'http://127.0.0.1:' + port + '/v1'; }, server.address().port);
        await page.type(connection + ' input[type=text]', 'resumed-fixture-model');
        await page.click('.studio-chat-send');
        await page.waitForFunction(() => document.querySelector('.studio-llm-response')?.textContent.trim() === 'Resumed the saved conversation.' &&
            !document.querySelector('.studio-chat-send')?.disabled, polling);
        const messages = payload.messages.map(message => message.content);
        assert.equal(messages.at(-1), 'Unsent follow-up after restart.');
        assert.ok(messages.includes('Desktop MCP result received.'));
        assert.ok(messages.includes('Continue after stopping.'));
        assert.ok(messages.every(message => !/Review this widget\.|Partial preview|Pause the streamed reply\./.test(message)));
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
}

async function verifyProjects(page, polling, parent, screenshot) {
    const picker = '.goblinator-project-picker';
    const form = '#goblinator-new-project';
    await page.waitForSelector(picker, { visible: true });
    await page.waitForSelector(`${picker} button[title$="StudioFixture"]`, { visible: true });
    assert.equal(await page.evaluate(() => location.hash.slice(1)), '', 'Normal startup must leave the workspace unselected.');
    assert.equal(await page.$('.addon-studio-preview'), null);
    if (screenshot) {
        await page.waitForSelector('.theia-preload', { hidden: true });
        await page.screenshot({ path: screenshot.replace(/\.png$/i, '-projects.png') });
    }
    await page.setViewport({ width: 660, height: 760 });
    await page.waitForSelector('.goblinator-project-art', { hidden: true });
    await page.setViewport({ width: 1440, height: 900 });
    await page.click(`${picker} .goblinator-project-primary`);
    const name = `${form} input[maxlength="48"]`;
    assert.equal(await page.$eval(name, input => input === document.activeElement), true);
    await page.type(name, 'StudioFixture');
    await page.type(`${form} input[placeholder]`, parent);
    await page.select(`${form} select`, 'retail');
    await page.click(`${form} button[type="submit"]`);
    await page.waitForFunction(() => /already exists/.test(document.querySelector('.goblinator-project-feedback')?.textContent), polling);
    await page.$eval(name, input => input.select());
    await page.keyboard.type('SecondAddon');
    await page.click(`${form} button[type="submit"]`);
    await page.waitForFunction(() => decodeURI(location.hash).endsWith('/SecondAddon') &&
        document.querySelector('.studio-project-target')?.value === 'retail', polling).catch(async error => {
        console.error(await page.evaluate(() => ({
            project: decodeURI(location.hash),
            target: document.querySelector('.studio-project-target')?.value,
            feedback: document.querySelector('.goblinator-project-feedback')?.textContent,
        })));
        throw error;
    });
    assert.match(await readFile(path.join(parent, 'SecondAddon', 'SecondAddon.toc'), 'utf8'), /^## Interface: 120107\n/);
    await page.waitForSelector(picker, { hidden: true });
    await page.click('#shell-tab-explorer-view-container');
    const starterXml = await page.waitForFunction(() => [...document.querySelectorAll('#files .theia-TreeNode')]
        .find(node => node.textContent.trim() === 'SecondAddon.xml'), polling);
    await starterXml.evaluate(node => node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })));
    await page.waitForFunction(() => document.querySelector('.studio-preview-filename')?.textContent === 'SecondAddon.xml', polling);
    const starter = await runLuaPreview(page, 'live', polling);
    await starter.click('Try me');
    await page.waitForSelector('.studio-lua-preview button[data-widget-type="Button"]::-p-text(Clicked)', { visible: true });
    await starter.back();
    async function openCommand(label) {
        await page.keyboard.press('F1');
        await page.waitForSelector('.quick-input-widget .quick-input-box input', { visible: true });
        await page.keyboard.type('Goblinator: ' + label);
        await page.waitForSelector('.quick-input-widget ::-p-text(Goblinator: ' + label + ')', { visible: true });
        await page.keyboard.press('Enter');
    }
    const panel = '.goblinator-release-tools:not(.lm-mod-hidden)';
    await openCommand('Source Control');
    await page.waitForSelector(panel + ' fieldset:not(:disabled)', { visible: true });
    await page.waitForFunction(s => document.querySelector(s + ' [role=status]')?.textContent.includes('workspace trust'), polling, panel);
    await page.locator(panel + ' button::-p-text(Initialize repository)').click();
    await page.locator(".workspace-trust-dialog button::-p-text(No, I don't trust the authors)").click();
    await page.waitForSelector(panel + ' fieldset:not(:disabled)', { visible: true });
    assert.equal(existsSync(path.join(parent, 'SecondAddon', '.git')), false);
    await page.locator(panel + ' button::-p-text(Initialize repository)').click();
    await page.locator('.workspace-trust-dialog button::-p-text(Yes, I trust the authors)').click();
    await page.waitForSelector(panel + ' .release-files code', { visible: true }).catch(async error => {
        console.error(await page.$eval(panel, element => element.innerText));
        throw error;
    });
    const first = await page.waitForFunction(selector => [...document.querySelectorAll(selector + ' .release-files > div')]
        .find(row => row.querySelector('code')?.textContent.includes('SecondAddon.lua'))?.querySelector('button'), polling, panel);
    await first.click();
    await page.waitForSelector(panel + ' button::-p-text(Staged diff)', { visible: true });
    await page.locator(panel + ' button::-p-text(Staged diff)').click();
    await page.waitForFunction(selector => document.querySelector(selector + ' pre')?.textContent.includes('SecondAddon_ExampleClick'), polling, panel);
    await openCommand('Publish to CurseForge');
    await page.type(panel + ' input[placeholder="Numeric CurseForge project ID"]', '12345');
    await page.type(panel + ' input[placeholder^="e.g."]', '42');
    await page.type(panel + ' textarea', 'Preview verification');
    await page.locator(panel + ' button::-p-text(Review release package)').click();
    await page.waitForFunction(selector => document.querySelector(selector + ' pre')?.textContent.includes('SecondAddon/SecondAddon.toc'), polling, panel);
    await page.waitForSelector(panel + ' button::-p-text(Upload reviewed release to CurseForge)', { visible: true });
    if (screenshot) await page.screenshot({ path: screenshot.replace(/\.png$/i, '-curseforge.png') });
    await page.type(panel + ' textarea', ' changed');
    await page.waitForSelector(panel + ' button::-p-text(Upload reviewed release to CurseForge)', { hidden: true });
    await page.select(panel + ' label:first-of-type + label select', 'update');
    await page.type(panel + ' input[placeholder="Existing CurseForge file ID"]', '678');
    await page.locator(panel + ' button::-p-text(Review file metadata)').click();
    await page.waitForFunction(selector => document.querySelector(selector + ' pre')?.textContent.includes('existing file 678'), polling, panel);
    console.log('Packaged source control trust, staging, diff, CurseForge package and metadata review passed.');

    await page.keyboard.press('F1');
    await page.waitForSelector('.quick-input-widget .quick-input-box input', { visible: true });
    await page.keyboard.type('Goblinator: Open Project');
    await page.waitForSelector('.quick-input-widget ::-p-text(Goblinator: Open Project)', { visible: true });
    await page.keyboard.press('Enter');
    const previous = await page.waitForSelector(`${picker} button[title$="StudioFixture"]`, { visible: true, timeout: polling.timeout })
        .catch(async error => {
            console.error(await page.evaluate(() => ({
                picker: document.querySelector('.goblinator-project-picker')?.innerText,
                palette: document.querySelector('.quick-input-widget')?.innerText,
                workbench: document.title,
            })));
            throw error;
        });
    assert.ok(previous);
    await page.locator(picker + ' button::-p-text(Import addon)').click();
    await page.type('#goblinator-import-project input[placeholder]', path.join(parent, 'StudioFixture'));
    await page.click('#goblinator-import-project input[type="checkbox"]');
    await page.click('#goblinator-import-project button[type="submit"]');
    await page.waitForSelector('[data-settings-section="connection"]', { visible: true, timeout: polling.timeout });
    console.log('Imported the existing addon and opened the optional connection settings.');
    await page.waitForFunction(() => decodeURI(location.hash).endsWith('/StudioFixture') &&
        document.querySelector('.studio-project-target')?.value === 'forever', polling);
}

async function main() {
    const profile = await mkdtemp(path.join(os.tmpdir(), 'addon-studio-spike-'));
    const workspace = path.join(profile, 'StudioFixture');
    await cp(sample, workspace, { recursive: true });
    const retailToc = path.join(workspace, 'StudioFixture_Mainline.toc');
    await writeFile(retailToc, (await readFile(retailToc, 'utf8')).trimEnd() + '\nImports.xml\n');
    await writeFile(path.join(workspace, 'Imports.xml'), '<Ui>\n    <Script file="Libs/Example/init.lua" />\n</Ui>\n');
    await writeFile(path.join(workspace, '.pkgmeta'), 'externals:\n  Libs/Example: example-source\n');
    const fixture = path.join(workspace, 'StudioFixture.xml');
    const source = await readFile(fixture, 'utf8');
    const config = path.join(profile, 'theia');
    await mkdir(config);
    await writeFile(path.join(config, 'settings.json'), JSON.stringify({
        'security.workspace.trust.startupPrompt': 'never',
        'files.autoSave': 'off',
    }));
    let app;
    let exited;
    let browser;
    const launch = async workspacePath => {
        app = spawn(executable || require('electron'), [
            ...(executable ? [] : [__dirname]), ...(workspacePath ? [workspacePath] : []), '--remote-debugging-port=0',
            '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--user-data-dir=' + profile
        ], {
            cwd: __dirname,
            env: { ...process.env, THEIA_CONFIG_DIR: config },
            stdio: ['ignore', 'inherit', 'inherit']
        });
        exited = new Promise(resolve => app.once('exit', resolve));
        const port = await devToolsPort(profile, app);
        browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:' + port, defaultViewport: null });
        const target = await browser.waitForTarget(target => target.type() === 'page' && target.url().includes('index.html'));
        const page = await target.page();
        await page.setViewport({ width: 1440, height: 900 });
        page.on('pageerror', error => process.stderr.write(error.message + '\n'));
        page.on('console', message => {
            if (message.type() === 'error' || message.type() === 'warn') {
                process.stderr.write(message.text() + '\n');
            }
        });
        page.on('requestfailed', request => {
            process.stderr.write(request.url() + ' ' + request.failure()?.errorText + '\n');
        });
        return page;
    };
    const closeWindow = async page => {
        await page.evaluate(() => window.electronTheiaCore.close());
        const timeout = new AbortController();
        try {
            await Promise.race([exited, delay(15000, undefined, { signal: timeout.signal }).then(() => {
                throw new Error('Goblinator did not close before the restart check.');
            })]);
        } finally {
            timeout.abort();
        }
        browser.disconnect();
        await rm(path.join(profile, 'DevToolsActivePort'), { force: true });
    };
    try {
        const page = await launch(workspace);
        const preview = '#addon-studio\\.framexml-preview';
        const polling = { polling: 100, timeout: 10000 };
        await page.waitForFunction(selector => document.querySelector(selector), polling, preview).catch(async error => {
            console.error(await page.evaluate(() => ({
                text: document.body.innerText.slice(0, 1000),
                widgets: [...document.querySelectorAll('.addon-studio-preview, [id*="theia-right"]')].map(e => e.id)
            })));
            throw error;
        });
        process.stdout.write('Opened the standalone workbench in Restricted Mode.\n');

        await page.click('#shell-tab-explorer-view-container');
        const file = await page.waitForFunction(() => [...document.querySelectorAll('#files .theia-TreeNode')]
            .find(node => node.textContent.trim() === 'StudioFixture.xml'), polling);
        await file.evaluate(row => row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })));
        await page.waitForSelector('.monaco-editor', { visible: true, timeout: 10000 }).catch(async error => {
            console.error(await page.evaluate(() => document.body.innerText.slice(0, 1400)));
            throw error;
        });
        process.stdout.write('Opened the FrameXML source in Monaco.\n');
        await page.waitForFunction(selector => document.querySelector(selector + ' .addon-studio-preview-frame')?.textContent === 'StudioFixture', polling, preview).catch(async error => {
            console.error(await page.evaluate(() => ({
                text: document.body.innerText.slice(0, 1800),
                status: document.querySelector('.addon-studio-preview-status')?.textContent,
                focused: document.activeElement?.className
            })));
            throw error;
        });
        const pane = await page.$eval(preview + ' .addon-studio-preview-frame', element => ({
            width: element.style.width, height: element.style.height
        }));
        assert.deepEqual(pane, { width: '220px', height: '112px' });
        await verifyLoadAndHandler(page, polling, workspace);

        await page.locator('.monaco-editor .view-line').click();
        await page.keyboard.down('Control');
        await page.keyboard.press('Home');
        await page.keyboard.up('Control');

        // Select just the width in the known fixture so the edit leaves the XML structure intact.
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        const column = source.split(/\r?\n/)[2].indexOf('220');
        for (let index = 0; index < column; index++) {
            await page.keyboard.press('ArrowRight');
        }
        await page.keyboard.down('Shift');
        for (let index = 0; index < 3; index++) {
            await page.keyboard.press('ArrowRight');
        }
        await page.keyboard.up('Shift');
        await page.keyboard.sendCharacter('248');
        await page.waitForFunction(selector => document.querySelector(selector + ' .addon-studio-preview-frame')?.style.width === '248px', polling, preview);
        assert.equal(await readFile(fixture, 'utf8'), source, 'Preview should update from unsaved changes.');

        await page.keyboard.down('Control');
        await page.keyboard.press('z');
        await page.keyboard.up('Control');
        await page.waitForFunction(selector => document.querySelector(selector + ' .addon-studio-preview-frame')?.style.width === '220px', polling, preview);
        assert.equal(await readFile(fixture, 'utf8'), source);

        await page.waitForFunction(() => document.body.classList.contains('addon-studio-iron-ember'), polling);
        const artwork = await page.evaluate(async () => {
            await document.fonts.ready;
            const canvas = document.querySelector('.addon-studio-preview-canvas');
            const frame = document.querySelector('.addon-studio-preview-frame');
            return {
                workspace: getComputedStyle(document.documentElement).getPropertyValue('--theia-editor-background').trim(),
                scene: getComputedStyle(canvas).backgroundImage.includes('data:image/jpeg'),
                border: getComputedStyle(frame, '::after').borderImageSource.includes('data:image/png'),
                font: document.fonts.check('700 16px "Studio Cinzel"'),
            };
        });
        assert.deepEqual(artwork, { workspace: '#11191e', scene: true, border: true, font: true });

        const grid = '.studio-preview-modes button[data-mode="grid"]';
        const scene = '.studio-preview-modes button[data-mode="scene"]';
        await page.focus(grid);
        await page.keyboard.press('Space');
        await page.waitForFunction(() => document.querySelector('.addon-studio-preview-canvas').dataset.mode === 'grid', polling);
        assert.equal(await page.$eval(grid, button => button.getAttribute('aria-pressed')), 'true');
        await page.select('.studio-preview-zoom', '1.5');
        const zoomedWidth = await page.$eval(preview + ' .addon-studio-preview-frame', element => element.getBoundingClientRect().width);
        assert.equal(zoomedWidth, 330);
        await page.select('.studio-preview-zoom', '1');
        await page.click(scene);
        await page.waitForFunction(() => document.querySelector('.addon-studio-preview-canvas').dataset.mode === 'scene', polling);
        assert.equal(await page.$eval(scene, button => button.getAttribute('aria-pressed')), 'true');
        assert.equal(await readFile(fixture, 'utf8'), source, 'Preview controls should leave the addon source unchanged.');
        const project = '.studio-addon-project';
        await page.click(project + ' summary');
        await page.waitForFunction(() => document.querySelector('.studio-project-status').textContent.includes('Interface 16001 declared.'), polling).catch(async error => {
            console.error(await page.$eval(project, node => node.innerText));
            throw error;
        });
        assert.deepEqual(await page.$$eval('.studio-project-files li', entries => entries.map(entry => entry.textContent)),
            ['StudioFixture.xml', 'Preview.lua']);
        await page.select('.studio-project-target', 'retail');
        await page.waitForFunction(() => document.querySelector('.studio-project-manifest').textContent.includes('_Mainline.toc') &&
            document.querySelector('.studio-project-status').textContent.includes('Interface 120107 declared.'), polling);
        await page.select('.studio-project-target', 'era');
        await page.waitForFunction(() => document.querySelector('.studio-project-status').textContent.includes('Expected 11509'), polling);
        await page.select('.studio-project-target', 'forever');
        await page.waitForFunction(() => document.querySelector('.studio-project-status').textContent.includes('Interface 16001 declared.'), polling).catch(async error => {
            console.error(await page.$eval(project, node => node.innerText));
            throw error;
        });
        await page.click(project + ' summary');

        const parent = '.addon-studio-preview-frame[data-frame-id="/0"]';
        const nested = '.addon-studio-preview-frame[data-frame-id="/0/0"]';
        await page.waitForSelector(nested, { visible: true });
        await page.select('.studio-frame-picker', '/0/0');
        assert.equal(await page.$eval(nested, element => element.getAttribute('aria-pressed')), 'true');
        await page.select('.studio-frame-picker', '/0');

        const box = await (await page.$(parent)).boundingBox();
        const x = box.x + 28;
        const y = box.y + 25;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 36, y - 24, { steps: 6 });
        await page.mouse.up();
        const expected = 'point="CENTER" x="36" y="24"';
        await page.waitForFunction(value => document.querySelector('.monaco-editor .view-lines').innerText
            .replaceAll('\u00a0', ' ').includes(value), polling, expected);
        assert.equal(await page.$eval(parent, element => element.getAttribute('aria-pressed')), 'true');
        assert.equal(await readFile(fixture, 'utf8'), source, 'Dragging must leave the saved file untouched.');
        await page.keyboard.down('Control');
        await page.keyboard.press('z');
        await page.keyboard.up('Control');
        await page.waitForFunction(value => !document.querySelector('.monaco-editor .view-lines').innerText
            .replaceAll('\u00a0', ' ').includes(value), polling, expected);

        await page.focus(nested);
        await page.keyboard.press('ArrowLeft');
        await page.waitForFunction(() => document.querySelector('.monaco-editor .view-lines').innerText
            .replaceAll('\u00a0', ' ').includes('x="-10" y="8"'), polling);
        await page.click('.monaco-editor .view-line');
        await page.keyboard.down('Control');
        await page.keyboard.press('z');
        await page.keyboard.up('Control');
        await page.waitForFunction(() => document.querySelector('.monaco-editor .view-lines').innerText
            .replaceAll('\u00a0', ' ').includes('x="-9" y="8"'), polling);
        await page.select('.studio-frame-picker', '/0');

        await selectColorTheme(page, 'Light (Theia)');
        await page.waitForFunction(() => !document.body.classList.contains('addon-studio-iron-ember'), polling);
        await selectColorTheme(page, 'Iron & Ember');
        await page.waitForFunction(() => document.body.classList.contains('addon-studio-iron-ember'), polling);

        await page.click('[data-insert="Frame"]');
        const createdFrame = '.addon-studio-preview-frame[data-frame-id="/1"]';
        await page.waitForSelector(createdFrame, { visible: true });
        await page.select('.studio-frame-picker', '/0');
        await page.click('[data-insert="Button"]');
        const createdButton = '.addon-studio-preview-frame[data-frame-id="/0/1"]';
        await page.waitForSelector(createdButton, { visible: true });
        await page.click('[data-insert="EditBox"]');
        await page.waitForSelector('.addon-studio-preview-frame[data-frame-id="/0/2"]', { visible: true });
        await page.select('.studio-frame-picker', '/0/1');
        await page.select('.studio-action-target', 'AS_StudioFixtureFrame1');
        await page.select('.studio-action-operation', 'toggle');
        await page.click('[data-apply-action]');
        await page.waitForFunction(() => document.querySelector('.studio-action-note').textContent
            .includes('Toggle visibility → AS_StudioFixtureFrame1'), polling);
        await page.click('[data-open-code]');
        await page.waitForFunction(() => document.activeElement.closest('.monaco-editor') &&
            document.querySelector('.monaco-editor .view-lines').innerText.includes('target:SetShown'), polling);

        await page.click('[data-test="toggle"]');
        await page.waitForSelector('input.studio-test-input', { visible: true });
        await page.type('input.studio-test-input', 'Sample text');
        assert.equal(await page.$eval('input.studio-test-input', el => el.value), 'Sample text');
        await page.click(createdButton);
        await page.waitForSelector(createdFrame, { hidden: true });
        await page.click(createdButton);
        await page.waitForSelector(createdFrame, { visible: true });
        await page.click('[data-test="toggle"]');
        await page.select('.studio-frame-picker', '/0/1');
        await page.click('[data-open-code]');

        await page.select('.studio-action-operation', 'clear');
        assert.deepEqual(await page.$$eval('.studio-action-target option', options => options.map(option => option.value)),
            ['AS_StudioFixtureInput1']);
        await page.click('[data-apply-action]');
        await page.waitForFunction(() => document.querySelector('.studio-action-note').textContent.includes('Clear input →'), polling);
        await page.click('[data-test="toggle"]');
        await page.type('input.studio-test-input', 'Clear me');
        await page.click(createdButton);
        assert.equal(await page.$eval('input.studio-test-input', el => el.value), '');
        await page.click('[data-test="toggle"]');
        await page.select('.studio-frame-picker', '/0/1');
        await page.click('[data-open-code]');
        const screenshot = process.argv[2];



        await page.keyboard.down('Control');
        await page.keyboard.press('z');
        await page.keyboard.up('Control');
        await page.waitForFunction(() => document.querySelector('.studio-action-note').textContent
            .includes('Toggle visibility → AS_StudioFixtureFrame1'), polling);
        assert.equal(await readFile(fixture, 'utf8'), source, 'Visual authoring and Test actions must leave the saved file untouched.');

        await page.setViewport({ width: 1024, height: 680 });
        await page.waitForFunction(() => {
            const canvas = document.querySelector('.addon-studio-preview-canvas');
            const toolbar = document.querySelector('.studio-preview-toolbar');
            return canvas.clientWidth >= 250 && canvas.clientHeight >= 130 &&
                toolbar.getBoundingClientRect().right <= window.innerWidth;
        }, polling);
        await page.setViewport({ width: 1440, height: 900 });
        await page.select('.studio-insert-target', 'canvas');
        assert.equal(await page.$eval('[data-insert="FontString"]', button => button.disabled), true);
        await page.select('.studio-insert-target', '/1');
        await page.click('[data-insert="FontString"]');
        await page.waitForSelector('.addon-studio-preview-frame[data-widget-type="FontString"]', { visible: true });
        await page.click('[data-insert="CheckButton"]');
        const checkbox = '.addon-studio-preview-frame[data-widget-type="CheckButton"]';
        await page.waitForSelector(checkbox, { visible: true });
        await page.click('[data-open-outline]');
        await page.waitForSelector('.studio-outline-list [data-outline-id="/1/0"]', { visible: true });
        await page.click('.studio-outline-list [data-outline-id="/1/0"]');
        assert.equal(await page.$eval(checkbox, control => control.getAttribute('aria-pressed')), 'true');
        if (screenshot) await page.screenshot({ path: screenshot });
        await page.click('.studio-outline > button');
        assert.equal(await page.$eval('.studio-frame-picker', select => select.value), '/1');
        await page.click('[data-open-outline]');

        await page.click('[data-test="toggle"]');
        await page.click('input.studio-test-check');
        assert.equal(await page.$eval('input.studio-test-check', control => control.checked), true);
        await page.click('[data-test="toggle"]');
        await page.select('.studio-frame-picker', '/1/0');
        await verifyLlm(page, polling, screenshot, workspace);

        process.stdout.write('PASS: live chat streaming, highlighted Markdown, live MCP activity, separate settings, WoW API lookup, Forever proposal review, grouped Undo and Redo, and Lua preview.\n');
        await page.keyboard.press('F1');
        const command = '.quick-input-widget .quick-input-box input';
        await page.waitForSelector(command, { visible: true });
        await page.keyboard.type('Save All');
        const saveAll = await page.waitForSelector('.quick-input-widget ::-p-text(File: Save All)', { visible: true });
        await saveAll.click();
        await page.waitForSelector(command, { hidden: true });
        await page.waitForFunction(() => !document.querySelector('.lm-TabBar-tab.theia-mod-dirty'), polling);
        await page.evaluate(() => {
            const prompt = document.querySelector('.studio-llm-prompt');
            prompt.value = 'Unsent follow-up after restart.';
            prompt.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await closeWindow(page);
        const reopened = await launch(workspace);
        await verifyRestartedChats(reopened, polling);
        process.stdout.write('PASS: clean desktop restart restored the active chat, interrupted reply and draft, and resumed the selected conversation with isolated context.\n');

        await closeWindow(reopened);
        const projects = await launch();
        await verifyProjects(projects, polling, profile, screenshot);
        await closeWindow(projects);

        const saved = path.join(profile, 'SmokeAddons.code-workspace');
        await writeFile(saved, JSON.stringify({ folders: [{ path: 'StudioFixture' }, { path: 'SecondAddon' }] }));
        const multiple = await launch(saved);
        await multiple.waitForFunction(() => decodeURI(location.hash).endsWith('/SmokeAddons.code-workspace') &&
            document.querySelector('.studio-project-target'), polling);
        await multiple.click('#shell-tab-explorer-view-container');
        await multiple.waitForFunction(() => ['StudioFixture', 'SecondAddon'].every(name =>
            Array.from(document.querySelectorAll('#files .theia-TreeNode')).some(node => node.textContent.trim() === name)), polling);
        await closeWindow(multiple);

        const recent = await launch();
        const savedRow = await recent.waitForSelector('.goblinator-project-picker button[title$="SmokeAddons.code-workspace"]', { visible: true });
        await savedRow.click();
        await recent.waitForFunction(() => decodeURI(location.hash).endsWith('/SmokeAddons.code-workspace') &&
            document.querySelector('.studio-project-target'), polling);
        process.stdout.write('PASS: startup project selection, starter addon creation and collision protection, project-specific targets, and recent multi-root workspaces.\n');
    } finally {
        browser?.disconnect();
        if (app?.exitCode === null) {
            app.kill();
        }
        await exited;
        await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
