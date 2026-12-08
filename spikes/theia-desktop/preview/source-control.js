const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { fileURLToPath } = require('node:url');
const fs = require('node:fs/promises');

const execute = promisify(execFile);
async function git(cwd, args) {
    try {
        const result = await execute('git', ['--literal-pathspecs', ...args], {
            cwd, windowsHide: true, timeout: 120000, maxBuffer: 4 * 1024 * 1024,
            env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
        });
        return result.stdout;
    } catch (error) {
        if (error.code === 'ENOENT') throw new Error('Install Git and reopen Goblinator.');
        const output = String(error.stderr || '');
        if (/not a git repository/i.test(output)) throw new Error('Open a Git repository or initialize this folder.');
        if (/identity unknown|who you are/i.test(output)) throw new Error('Configure your Git user.name and user.email before committing.');
        if (/non-fast-forward|fetch first|diverg/i.test(output)) throw new Error('The branches have diverged. Fetch and reconcile the changes before pushing.');
        if (/authentication|permission denied|could not read Username/i.test(output)) throw new Error('Git authentication failed. Check your credential manager or SSH key.');
        if (/would be overwritten|not possible to fast-forward/i.test(output)) throw new Error('Git could not fast-forward. Resolve local changes or branch divergence first.');
        throw new Error('Git could not complete ' + args[0] + '. Check the repository, remote, and Git configuration.');
    }
}

async function sourceControl(root, operation, value = '') {
    const folder = await fs.realpath(fileURLToPath(root));
    if (operation === 'clone' || operation === 'addOrigin') {
        if (!/^(?:https:\/\/github\.com\/|git@github\.com:)[\w-]+\/[\w.-]+$/i.test(value)) throw new Error('Enter a GitHub HTTPS or SSH repository URL.');
    }
    if (operation === 'clone') {
        if ((await fs.readdir(folder)).length) throw new Error('Open an empty folder to clone into.');
        await git(folder, ['clone', '--', value, '.']);
    }
    if (operation === 'init') await git(folder, ['init']);
    const repo = (await git(folder, ['rev-parse', '--show-toplevel'])).trim();
    const branch = (await git(repo, ['branch', '--show-current'])).trim();
    const status = async () => {
        const records = (await git(repo, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'])).split('\0').filter(Boolean);
        const remotes = (await git(repo, ['remote'])).trim().split(/\s+/);
        let origin = '';
        if (remotes.includes('origin')) {
            const url = (await git(repo, ['remote', 'get-url', '--push', 'origin'])).trim();
            origin = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/i.test(url) || /^git@github\.com:[\w.-]+\/[\w.-]+$/i.test(url) ? url : 'Configured Git remote';
        }
        return { repo, branch, origin, files: records.map(row => ({ code: row.slice(0, 2), path: row.slice(3) })) };
    };
    if (operation === 'init' || operation === 'clone' || operation === 'status') return status();
    if (['stage', 'unstage', 'diff', 'stagedDiff'].includes(operation)) {
        const state = await status();
        if (!state.files.some(file => file.path === value)) throw new Error('Refresh the changed files and select a file.');
        if (operation.endsWith('Diff') || operation === 'diff') {
            return git(repo, ['diff', '--no-ext-diff', '--no-textconv', ...(operation === 'stagedDiff' ? ['--cached'] : []), '--', value]);
        }
        if (operation === 'stage') await git(repo, ['add', '--', value]);
        else await git(repo, ['reset', '-q', '--', value]);
    } else if (operation === 'commit') {
        if (!value.trim()) throw new Error('Enter a commit message.');
        await git(repo, ['commit', '-m', value.trim()]);
    } else if (operation === 'addOrigin') {
        await git(repo, ['remote', 'add', 'origin', value]);
    } else if (operation === 'fetch') {
        await git(repo, ['fetch', 'origin']);
    } else if (operation === 'pull' || operation === 'push') {
        if (!branch) throw new Error('Check out a local branch first.');
        await git(repo, operation === 'push' ? ['push', '--set-upstream', 'origin', branch] : ['pull', '--ff-only', 'origin', branch]);
    } else throw new Error('Unknown source control action.');
    return status();
}

module.exports = { sourceControl };
