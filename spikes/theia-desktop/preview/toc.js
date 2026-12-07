const targets = Object.freeze([
    { id: 'forever', label: 'WoW Forever', build: '1.60.1.71139', interface: 16001,
        suffixes: ['Forever', 'Camelot', 'Mainline'], gameTypes: ['forever', 'camelot', 'mainline'], game: 'Camelot', family: 'Mainline' },
    { id: 'retail', label: 'Retail', build: '12.1.7.71238', interface: 120107,
        suffixes: ['Mainline'], gameTypes: ['standard', 'mainline'], game: 'Standard', family: 'Mainline' },
    { id: 'mists', label: 'Mists Classic', build: '5.5.4.71089', interface: 50504,
        suffixes: ['Mists', 'Classic'], gameTypes: ['mists', 'classic'], game: 'Mists', family: 'Classic' },
    { id: 'era', label: 'Classic Era', build: '1.15.9.70576', interface: 11509,
        suffixes: ['Vanilla', 'Classic'], gameTypes: ['vanilla', 'classic'], game: 'Vanilla', family: 'Classic' },
    { id: 'anniversary', label: 'Burning Crusade Anniversary', build: '2.5.6.70577', interface: 20506,
        suffixes: ['TBC', 'Classic'], gameTypes: ['tbc', 'classic'], game: 'TBC', family: 'Classic' },
]);

const sourceCommits = Object.freeze({
    forever: 'd9c22e32cb240afb82bb2ecefbb78ef935333f59', retail: '978ef21c3a9f4427064bea2bc5175aba034518b6',
    mists: 'b440d809126599ab29ce7a85cb4be18266d48883', era: '4192ac60067fc55566182291bc67c85dd9b6794d',
    anniversary: '68e0a2ec559d9761dfc4e7f864c3944f9d758a49',
});

function tocCandidates(folderName, target) {
    return [...target.suffixes.flatMap(suffix => [
        folderName + '_' + suffix + '.toc',
        folderName + '-' + suffix + '.toc',
    ]), folderName + '.toc'];
}

function matchesGameType(value, target) {
    return value.toLowerCase().split(/[\s,]+/).some(token => target.gameTypes.includes(token));
}

function readToc(source, target, locale = 'enUS') {
    const metadata = new Map();
    const metadataLines = new Map();
    const entries = [];
    const required = new Map();
    const optional = new Map();
    let unresolved = 0;
    let lineNumber = 0;
    for (const line of source.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)) {
        lineNumber++;
        const trimmed = line.trim();
        if (!trimmed) {
            continue;
        }
        if (trimmed.startsWith('#')) {
            const tag = /^##\s*([^:]+):\s*(.*)$/.exec(trimmed);
            if (tag) {
                const key = tag[1].trim().toLowerCase();
                metadata.set(key, tag[2]);
                metadataLines.set(key, lineNumber);
                if (['dependencies', 'requireddeps', 'deps', 'optionaldeps'].includes(key)) {
                    const list = key === 'optionaldeps' ? optional : required;
                    for (const name of tag[2].split(/[\s,]+/).filter(Boolean)) {
                        if (!list.has(name.toLowerCase())) list.set(name.toLowerCase(), { name, line: lineNumber });
                    }
                }
            }
            continue;
        }

        const flags = [...trimmed.matchAll(/\[(AllowLoadGameType|ExcludeLoadGameType)\s+([^\]]+)\]/gi)];
        const locales = [...trimmed.matchAll(/\[(AllowLoadTextLocale|ExcludeLoadTextLocale)\s+([^\]]+)\]/gi)];
        const excluded = flags.some(([, name, value]) =>
            matchesGameType(value, target) === (name.toLowerCase() === 'excludeloadgametype')) ||
            locales.some(([, name, value]) => value.toLowerCase().split(/[\s,]+/).includes(locale.toLowerCase()) ===
                (name.toLowerCase() === 'excludeloadtextlocale'));
        if (excluded) {
            continue;
        }

        const file = trimmed.replace(/\[(AllowLoadGameType|ExcludeLoadGameType|AllowLoadTextLocale|ExcludeLoadTextLocale)\s+[^\]]+\]/gi, '')
            .trim().replace(/\[Family\]/gi, target.family).replace(/\[Game\]/gi, target.game)
            .replaceAll('\\', '/');
        if (/\[|\]/.test(file)) {
            unresolved++;
        }
        if (file) {
            entries.push({ file, line: lineNumber });
        }
    }

    const interfaces = [...new Set((metadata.get('interface') ?? '').split(/[,\s]+/)
        .filter(value => /^\d+$/.test(value)).map(Number))];
    const allow = metadata.get('allowloadgametype');
    const exclude = metadata.get('excludeloadgametype');
    const excludedBy = allow && !matchesGameType(allow, target) ? 'allowloadgametype'
        : exclude && matchesGameType(exclude, target) ? 'excludeloadgametype' : undefined;
    const dependencyEntries = [...required.values()];
    return {
        title: metadata.get('title'),
        interfaces,
        allowed: !excludedBy,
        exclusionLine: metadataLines.get(excludedBy),
        files: entries.map(entry => entry.file),
        entries,
        unresolved,
        dependencies: dependencyEntries.map(entry => entry.name),
        dependencyEntries,
        optionalEntries: [...optional.values()].filter(entry => !required.has(entry.name.toLowerCase())),
        metadata: Object.fromEntries(metadata),
    };
}

module.exports = { readToc, targets, tocCandidates, sourceCommits };
