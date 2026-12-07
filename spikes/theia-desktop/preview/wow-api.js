const { parse } = require('luaparse');
const { targets, sourceCommits } = require('./toc');
const catalog = {
    ...require('./api-data/catalog.json'),
    retail: require('./api-data/catalog-retail.json'),
    era: require('./api-data/catalog-era.json'),
    anniversary: require('./api-data/catalog-anniversary.json'),
};

const declarations = new Map();
const resultLimit = 8;
const scanLimit = 256000;
const symbolPattern = /^[A-Za-z_][A-Za-z0-9_]*(?:[.:][A-Za-z_][A-Za-z0-9_]*)*$/;
const sections = ['Arguments', 'Returns', 'Payload', 'Fields', 'Values'];
const identity = new Set(['Name', 'Type', 'Namespace', 'LiteralName', ...sections]);
const parameterKeys = new Set(['Name', 'Type', 'InnerType', 'Nilable', 'Default', 'EnumValue', 'Value']);
const restrictionKey = /Secret|Protected|Restricted|Precondition|Taint|RequiresHardware|Secure/;
const sourceBase = 'https://github.com/Gethe/wow-ui-source/blob/';
const evidenceNote = 'These are source declarations. Addon access, loading, and runtime behavior are unverified.';

function snapshotFor(id, build, interfaceNumber) {
    const snapshot = catalog[id];
    if (snapshot?.build === build && snapshot.interface === interfaceNumber && snapshot.commit === sourceCommits[id]) return snapshot;
}

function targetIndex(targetId) {
    const target = targets.find(value => value.id === targetId);
    if (!target) throw new Error('Choose a WoW target for API lookup.');
    const { id, label, build } = target;
    const snapshot = snapshotFor(id, build, target.interface);
    const profile = { targetId: id, label, build, interface: target.interface };
    if (!snapshot) return { profile };
    if (!declarations.has(id)) {
        const index = new Map();
        for (const row of snapshot.records) {
            const key = row[0].toLowerCase();
            if (!index.has(key)) index.set(key, []);
            index.get(key).push(row);
        }
        declarations.set(id, index);
    }
    return { profile: { ...profile, commit: snapshot.commit }, index: declarations.get(id) };
}

function attributes(value, skip) {
    return Object.entries(value).filter(([key]) => !skip.has(key))
        .map(([key, detail]) => detail === true ? key : key + '=' + JSON.stringify(detail));
}

function fieldSignature(field) {
    const { Name, Type, InnerType, Nilable, Default, EnumValue, Value } = field;
    const literal = EnumValue ?? Value;
    if (literal !== undefined) return Name + '=' + JSON.stringify(literal);
    const attrs = attributes(field, parameterKeys);
    return Name + ': ' + Type + (InnerType ? '<' + InnerType + '>' : '') + (Nilable ? '?' : '') +
        (Default === undefined ? '' : '=' + JSON.stringify(Default)) + (attrs.length ? ' [' + attrs.join(', ') + ']' : '');
}

function summarize(row, commit, usage) {
    const [symbol, kind, file, line, environment, declaration] = row;
    const metadata = attributes(declaration, identity);
    if (environment !== 'All') metadata.unshift('Environment=' + environment);
    const hasRestrictions = environment !== 'All' || [declaration, ...sections.flatMap(key => declaration[key] ?? [])]
        .some(value => Object.keys(value).some(key => restrictionKey.test(key) && value[key] !== false));
    const args = declaration.Payload ?? declaration.Arguments ?? [];
    const returns = declaration.Returns?.map(fieldSignature).join(', ');
    const fields = declaration.Fields ?? declaration.Values;
    let signature = symbol;
    if (['function', 'method', 'event', 'callbacktype'].includes(kind)) signature += '(' + args.map(fieldSignature).join(', ') + ')';
    if (returns) signature += ' → ' + returns;
    if (fields) signature += ' { ' + fields.map(fieldSignature).join(', ') + ' }';
    return {
        symbol, kind, hasRestrictions,
        signature: signature.length <= 1200 ? signature : signature.slice(0, 1199) + '…',
        annotations: metadata.join(', ').slice(0, 600),
        sourceUrl: sourceBase + commit + '/Interface/AddOns/Blizzard_APIDocumentationGenerated/' + file + '#L' + line,
        ...(usage && { usage }),
    };
}

function report(profile, records = [], unresolved = [], limited = false) {
    return { ...profile, records, unresolved, limited };
}

function lookupApi({ targetId, query, exactOnly = false } = {}) {
    const { profile, index } = targetIndex(targetId);
    const symbol = typeof query === 'string' && query.length <= 120 ? query.trim() : '';
    if (!symbolPattern.test(symbol)) throw new Error('Enter one WoW API symbol or namespace, such as C_Spell.GetSpellInfo.');
    if (!index) return report(profile);
    const key = symbol.toLowerCase();
    const exact = index.get(key);
    const matches = exact ?? (exactOnly ? [] : [...index.keys()].filter(name => key.length >= 3 && name.startsWith(key)).sort()
        .slice(0, resultLimit + 1).flatMap(name => index.get(name)));
    return report(profile, matches.slice(0, resultLimit).map(row => summarize(row, profile.commit)),
        matches.length ? [] : [symbol], matches.length > resultLimit);
}

function targetProfiles() {
    return targets.map(({ id, label, build, interface: interfaceNumber }) => {
        const snapshot = snapshotFor(id, build, interfaceNumber);
        const sourceCommit = sourceCommits[id];
        return { targetId: id, label, build, interface: interfaceNumber, exactCatalog: !!snapshot, sourceCommit,
            declarationCount: snapshot?.records.length ?? 0,
            sourceUrl: sourceBase + sourceCommit + '/version.txt',
            uiSource: 'https://github.com/Gethe/wow-ui-source/tree/' + sourceCommit + '/Interface/AddOns' };
    });
}

function compareApi({ targetId, otherTargetId, query }) {
    if (targetId === otherTargetId) throw new Error('Choose a different comparison target.');
    const read = id => {
        const result = lookupApi({ targetId: id, query, exactOnly: true });
        return { ...result, status: !result.commit ? 'catalog-unavailable' : result.records.length ? 'declared' : 'unresolved',
            sourceUrl: sourceBase + sourceCommits[id] + '/version.txt' };
    };
    const from = read(targetId);
    const to = read(otherTargetId);
    const contracts = records => records.map(({ kind, signature, annotations }) => JSON.stringify([kind, signature, annotations])).sort().join('\n');
    const comparison = from.status !== 'declared' || to.status !== 'declared' || from.limited || to.limited ? 'unverified'
        : contracts(from.records) === contracts(to.records) ? 'same-declared-contract' : 'different-declared-contract';
    return { query, comparison, from, to, note: evidenceNote };
}

function isEventCall(base) {
    return base?.type === 'MemberExpression' && base.indexer === ':' &&
        ['RegisterEvent', 'RegisterUnitEvent', 'UnregisterEvent'].includes(base.identifier.name);
}

function callReference(node) {
    if (!['CallExpression', 'StringCallExpression', 'TableCallExpression'].includes(node.type)) return;
    const { base } = node;
    if (isEventCall(base)) {
        const first = node.arguments?.[0] ?? node.argument;
        const symbol = first?.type === 'StringLiteral' && /^['"]([A-Z][A-Z0-9_]+)['"]$/.exec(first.raw)?.[1];
        if (symbol) return { symbol, kind: 'event' };
    } else if (base.type === 'Identifier' && !base.isLocal) {
        return { symbol: base.name, kind: 'function' };
    } else if (base.type === 'MemberExpression' && base.indexer === '.' &&
        base.base.type === 'Identifier' && !base.base.isLocal) {
        if (base.base.name.startsWith('C_')) return { symbol: base.base.name + '.' + base.identifier.name, kind: 'function' };
        if (base.base.name === '_G') return { symbol: base.identifier.name, kind: 'function' };
    }
}

function sourceEvidence(targetId, files) {
    const { profile, index } = targetIndex(targetId);
    if (!index) return report(profile);
    const found = new Map();
    const unresolved = new Set();
    let scanned = 0;
    let limited = false;
    for (const { path, content } of files) {
        if (!/\.lua$/i.test(path)) continue;
        if (content.length + scanned > scanLimit) {
            limited = true;
            continue;
        }
        scanned += content.length;
        const references = [];
        try {
            parse(content, { luaVersion: '5.1', scope: true, locations: true, onCreateNode: node => {
                const ref = callReference(node);
                if (ref) references.push({ ...ref, line: node.loc.start.line });
            } });
        } catch {
            limited = true;
            continue;
        }
        for (const { symbol, kind, line } of references) {
            const rows = index.get(symbol.toLowerCase())?.filter(row => row[0] === symbol && row[1] === kind);
            if (rows?.length) {
                for (const row of rows) {
                    if (!found.has(row)) found.set(row, { path, line });
                }
            } else if ((symbol.startsWith('C_') || kind === 'event') && unresolved.size <= resultLimit) {
                unresolved.add(symbol);
            }
        }
    }
    const matches = [...found].map(([row, usage]) => summarize(row, profile.commit, usage));
    matches.sort((a, b) => Number(b.hasRestrictions) - Number(a.hasRestrictions));
    return report(profile, matches.slice(0, resultLimit), [...unresolved].slice(0, resultLimit),
        limited || matches.length > resultLimit || unresolved.size > resultLimit);
}

function promptEvidence(targetId, query, prompt, files) {
    const { profile, index } = targetIndex(targetId);
    const requested = query ? lookupApi({ targetId, query }) : report(profile);
    if (!index) return requested;
    const fromSource = sourceEvidence(targetId, files);
    const names = new Set(prompt.match(/[A-Za-z_][A-Za-z0-9_]*(?:[.:][A-Za-z_][A-Za-z0-9_]*)*/g));
    const records = new Map();
    let limited = requested.limited || fromSource.limited;
    const add = record => {
        const key = record.symbol + '|' + record.kind + '|' + record.sourceUrl;
        if (records.has(key)) return;
        if (records.size < resultLimit) records.set(key, record);
        else limited = true;
    };
    requested.records.forEach(add);
    const unresolved = new Set(requested.unresolved);
    for (const name of names) {
        const rows = index.get(name.toLowerCase());
        if (rows) rows.forEach(row => add(summarize(row, profile.commit)));
        else if (/^C_\w+\.\w+$/.test(name) && unresolved.size <= resultLimit) unresolved.add(name);
    }
    fromSource.records.forEach(add);
    fromSource.unresolved.forEach(symbol => unresolved.add(symbol));
    return report(profile, [...records.values()], [...unresolved].slice(0, resultLimit), limited || unresolved.size > resultLimit);
}

function evidencePrompt(evidence) {
    const target = evidence.label + ' build ' + evidence.build + ' (Interface ' + evidence.interface + ')';
    if (!evidence.commit) return 'WoW API evidence for ' + target + ': no exact-build catalog. State that API availability is unverified.';
    return [
        'WoW API evidence for ' + target + ' at source commit ' + evidence.commit + '.',
        evidenceNote + ' Keep secret values opaque and respect the declared restrictions. Do not invent signatures or interpret absent entries as removed.',
        ...evidence.records.map(item => item.kind + ' ' + item.signature + (item.annotations ? ' [' + item.annotations + ']' : '') + ' · ' + item.sourceUrl),
        ...(evidence.unresolved.length ? ['No source declaration found for: ' + evidence.unresolved.join(', ')] : []),
        ...(evidence.limited ? ['Evidence is limited to a bounded set of matches.'] : []),
    ].join('\n');
}

module.exports = { lookupApi, compareApi, targetProfiles, promptEvidence, evidencePrompt, sourceEvidence };
