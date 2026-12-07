const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lookupApi, compareApi, sourceEvidence, targetProfiles } = require('../preview/wow-api');

test('looks up source declarations at the exact client build', () => {
    const forever = lookupApi({ targetId: 'forever', query: 'unithealth' });
    assert.equal(forever.build, '1.60.1.71139');
    assert.equal(forever.interface, 16001);
    const [health] = forever.records;
    assert.equal(health.symbol, 'UnitHealth');
    assert.equal(health.hasRestrictions, true);
    assert.match(health.annotations, /SecretReturns.*AllowedWhenUntainted/);
    assert.match(health.sourceUrl, /d9c22e32cb240afb82bb2ecefbb78ef935333f59\/.*UnitDocumentation\.lua#L1525$/);
    const mists = lookupApi({ targetId: 'mists', query: 'UnitHealth' });
    assert.equal(mists.records[0].hasRestrictions, false);
    assert.notEqual(mists.commit, forever.commit);
    const profiles = targetProfiles();
    assert.deepEqual(profiles.map(({ declarationCount }) => declarationCount), [10260, 10341, 7435, 7436, 7436]);
    for (const profile of profiles) {
        assert.equal(profile.exactCatalog, true);
        const result = lookupApi({ targetId: profile.targetId, query: 'UnitHealth' });
        assert.equal(result.commit, profile.sourceCommit);
        assert.ok(result.records[0].sourceUrl.includes(profile.sourceCommit));
    }
});

test('bounds namespace searches and preserves the distinction between absent symbols and invalid queries', () => {
    const lookup = query => lookupApi({ targetId: 'forever', query });
    const broad = lookup('C_Spell');
    assert.equal(broad.records.length, 8);
    assert.equal(broad.limited, true);
    assert.deepEqual(lookup('C_Spell.StudioMissing').unresolved, ['C_Spell.StudioMissing']);
    assert.throws(() => lookup('https://example.com/path'), /one WoW API symbol/);
    assert.throws(() => lookupApi({ targetId: 'ptr', query: 'UnitHealth' }), /Choose a WoW target/);
    const comparison = compareApi({ targetId: 'retail', otherTargetId: 'anniversary', query: 'C_Spell.StudioMissing' });
    assert.equal(comparison.comparison, 'unverified');
    assert.equal(comparison.to.status, 'unresolved');
});

test('reports cited direct calls and literal events without treating comments or shadowed identifiers as API use', () => {
    const source = [
        '-- UnitHealth("player")',
        'local message = "C_Spell.GetSpellInfo(123)"',
        'local function UnitHealth() return 10 end',
        'local value = UnitHealth()',
        'local C_Item = { StudioMissing = function() end }; C_Item.StudioMissing()',
        'local frame = CreateFrame("Frame")',
        'frame:RegisterEvent("ADDON_LOADED")',
        'C_Spell.StudioMissing(123)',
        'local info = C_Spell.GetSpellInfo(123)',
    ].join('\n');
    const result = sourceEvidence('forever', [{ path: 'Core.lua', content: source }]);
    assert.deepEqual(result.records.map(record => [record.symbol, record.usage.line]).sort(),
        [['ADDON_LOADED', 7], ['C_Spell.GetSpellInfo', 9]]);
    assert.deepEqual(result.unresolved, ['C_Spell.StudioMissing']);
});
