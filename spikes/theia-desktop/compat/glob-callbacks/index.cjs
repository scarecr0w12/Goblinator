'use strict';

const { glob: walk, globSync: walkSync, hasMagic } = require('glob');

const windows = process.platform === 'win32';

function searchOptions(options) {
    return { windowsPathsNoEscape: windows, ...options };
}

function formatMatches(matches, pattern, options) {
    const { ignore, nonull, nosort } = options;
    const hasExclusions = Array.isArray(ignore) ? ignore.length > 0 : Boolean(ignore);
    // The Windows trash integration checks unmatched literal paths with lstat.
    // An exclusion must prevent a pattern from falling back to a literal path.
    if (!matches.length && nonull && !hasExclusions && typeof pattern === 'string') matches = [pattern];
    if (windows) matches = matches.map(match => match.replaceAll('\\', '/'));
    return nosort ? matches : matches.sort((left, right) => left.localeCompare(right, 'en'));
}

function glob(pattern, options, callback) {
    if (typeof options === 'function') {
        callback = options;
        options = {};
    }
    const config = searchOptions(options);
    const result = walk(pattern, config).then(matches => formatMatches(matches, pattern, config));
    if (callback === undefined) return result;
    result.then(matches => callback(null, matches), callback);
}

function sync(pattern, options) {
    const config = searchOptions(options);
    return formatMatches(walkSync(pattern, config), pattern, config);
}

module.exports = Object.assign(glob, {
    glob,
    sync,
    hasMagic: (pattern, options) => hasMagic(pattern, { magicalBraces: true, ...searchOptions(options) }),
});
