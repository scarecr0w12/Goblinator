const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readToc, targets, tocCandidates } = require('../preview/toc');

test('selects edition and family manifest variants ahead of the base TOC', () => {
    const forever = targets.find(target => target.id === 'forever');
    assert.deepEqual(tocCandidates('Journal', forever),
        ['Journal_Forever.toc', 'Journal-Forever.toc', 'Journal_Camelot.toc', 'Journal-Camelot.toc',
            'Journal_Mainline.toc', 'Journal-Mainline.toc', 'Journal.toc']);
    const era = targets.find(target => target.id === 'era');
    assert.equal(tocCandidates('Journal', era)[0], 'Journal_Vanilla.toc');
});

test('reads multiple interfaces and evaluates game filters while preserving load order', () => {
    const [forever, retail] = targets;
    const source = '\uFEFF## Title: Journal\r\n## Interface: 16001, 120107\r\n## AllowLoadGameType: mainline\n' +
        'Core.lua\n[Game]\\UI.xml [AllowLoadGameType camelot]\nRetail.lua [ExcludeLoadGameType camelot]\nTail.lua\n';
    assert.deepEqual(readToc(source, forever).interfaces, [16001, 120107]);
    assert.deepEqual(readToc(source, forever).files, ['Core.lua', 'Camelot/UI.xml', 'Tail.lua']);
    assert.deepEqual(readToc(source, retail).files, ['Core.lua', 'Retail.lua', 'Tail.lua']);
    assert.equal(readToc(source, targets[2]).allowed, false);
});

test('selects locale sources and reads required addon metadata', () => {
    const source = '## RequiredDeps: Shared, Tools\n## X-Sample-API: 2\n' +
        'English.lua [AllowLoadTextLocale enUS]\nFrench.lua [AllowLoadTextLocale frFR]\n' +
        'Fallback.lua [ExcludeLoadTextLocale enUS, frFR]\n';
    const manifest = readToc(source, targets[0]);
    assert.deepEqual(manifest.files, ['English.lua']);
    assert.deepEqual(manifest.dependencies, ['Shared', 'Tools']);
    assert.equal(manifest.metadata['x-sample-api'], '2');
    assert.deepEqual(readToc(source, targets[0], 'frFR').files, ['French.lua']);
});
