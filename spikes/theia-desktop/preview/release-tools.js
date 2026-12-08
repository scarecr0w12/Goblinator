const { BaseWidget } = require('@theia/core/lib/browser/widgets/widget');
const { node, field, input, button } = require('./llm-elements');
require('./release-tools.css');

const gitId = 'goblinator.sourceControl';
const forgeId = 'goblinator.curseforge';
class ReleaseTools extends BaseWidget {
    constructor(kind, workspace, service, trust) {
        super();
        this.id = kind;
        this.title.label = kind === gitId ? 'Source Control' : 'Publish to CurseForge';
        this.title.iconClass = 'codicon codicon-' + (kind === gitId ? 'source-control' : 'cloud-upload');
        this.title.closable = true;
        this.node.classList.add('goblinator-release-tools');
        this.service = service;
        this.workspace = workspace;
        this.trust = trust;
        this.controls = node('fieldset');
        this.status = node('p');
        this.status.setAttribute('role', 'status');
        this.root = node('select');
        for (const { resource } of workspace.tryGetRoots().filter(item => item.resource.scheme === 'file')) {
            this.root.add(new Option(resource.path.toString(), resource.toString()));
        }
        this.node.append(node('h1', '', this.title.label), this.controls, this.status);
        this.controls.append(field('Workspace folder', this.root));
        if (!this.root.value) {
            this.status.textContent = 'Open a local addon workspace first.';
            return;
        }
        if (kind === gitId) this.buildGit();
        else this.buildForge();
    }

    action(label, handler) {
        return button(label, () => this.run(handler));
    }

    async run(handler) {
        if (this.controls.disabled) return;
        this.controls.disabled = true;
        this.status.textContent = 'Working…';
        try {
            if (!this.workspace.tryGetRoots().some(item => item.resource.toString() === this.root.value)) throw new Error('Reopen this tool for the current workspace folder.');
            this.status.textContent = (await handler()) || '';
        }
        catch (error) { this.status.textContent = error.message || 'Operation failed.'; }
        finally { this.controls.disabled = false; }
    }

    buildGit() {
        this.repo = node('p');
        this.changes = node('div', 'release-files');
        const diff = node('pre');
        const message = input('text', 'Describe the staged changes', 500);
        const origin = input('text', 'https://github.com/owner/repository.git', 300);
        const apply = async (op, value, interactive = true) => {
            if (!(await this.trust.getWorkspaceTrust()) && (!interactive || !(await this.trust.requestWorkspaceTrust()))) {
                return 'Source Control requires workspace trust to run Git. Select Refresh changes to review the trust request.';
            }
            const result = await this.service.sourceControl(this.root.value, op, value);
            if (typeof result === 'string') { diff.textContent = result || 'No differences in this comparison.'; return; }
            diff.textContent = '';
            this.repo.textContent = result.repo + '  ·  ' + (result.branch || 'Detached HEAD') + '  ·  ' + (result.origin || 'No origin');
            this.changes.replaceChildren();
            for (const item of result.files) {
                const row = node('div');
                row.append(node('code', '', item.code + '  ' + item.path));
                if (item.code[1] !== ' ') row.append(this.action('Stage', () => apply('stage', item.path)));
                if (item.code[0] !== ' ' && item.code[0] !== '?') row.append(this.action('Unstage', () => apply('unstage', item.path)),
                    this.action('Staged diff', () => apply('stagedDiff', item.path)));
                if (item.code[1] !== ' ' && item.code !== '??') row.append(this.action('Diff', () => apply('diff', item.path)));
                this.changes.append(row);
            }
            if (!result.files.length) this.changes.append(node('p', '', 'Working tree clean.'));
            origin.parentElement.hidden = !!result.origin;
            add.hidden = !!result.origin;
            clone.hidden = true;
            if (op === 'commit') message.value = '';
            return op === 'status' ? '' : 'Git ' + op + ' completed.';
        };
        const clone = this.action('Clone GitHub into empty folder', () => apply('clone', origin.value.trim()));
        const add = this.action('Connect GitHub origin', () => apply('addOrigin', origin.value.trim()));
        this.controls.append(this.repo, this.action('Refresh changes', () => apply('status')), this.action('Initialize repository', () => apply('init')),
            this.changes, diff, field('Commit message', message), this.action('Commit staged changes', () => apply('commit', message.value)),
            field('GitHub repository', origin), add, clone, this.action('Fetch origin', () => apply('fetch')), this.action('Pull current branch', () => apply('pull')),
            this.action('Push current branch', () => apply('push')));
        this.root.onchange = () => { this.repo.textContent = ''; origin.parentElement.hidden = false; add.hidden = false; clone.hidden = false; origin.value = ''; this.changes.replaceChildren(); diff.textContent = ''; this.run(() => apply('status')); };
        this.run(() => apply('status', undefined, false));
    }

    buildForge() {
        const mode = node('select');
        mode.add(new Option('Upload an addon release', 'upload'));
        mode.add(new Option('Update an existing file’s metadata', 'update'));
        const fileId = input('text', 'Existing CurseForge file ID', 16);
        const archive = input('text', 'Addon folder or built ZIP, relative to the workspace', 1024);
        archive.value = '.';
        const project = input('text', 'Numeric CurseForge project ID', 16);
        const key = () => 'goblinator.curseforge.project.' + this.root.value;
        const loadProject = () => { project.value = localStorage.getItem(key()) || ''; };
        loadProject();
        const token = input('password', 'Author API token', 1024);
        const versions = node('select');
        versions.multiple = true;
        versions.size = 7;
        const load = this.action('Load WoW versions', async () => {
            const rows = await this.service.forgeVersions(token.value);
            versions.replaceChildren(...rows.map(row => new Option(row.name + ' (' + (row.slug || row.id) + ')', row.id)));
            invalidate();
            return rows.length + ' versions loaded.';
        });
        const ids = input('text', 'e.g. 12345, 67890', 400);
        const related = node('textarea');
        related.placeholder = 'One per line, e.g. requiredDependency ace3';
        const channel = node('select');
        for (const name of ['alpha', 'beta', 'release']) channel.add(new Option(name, name));
        const name = input('text', 'Optional release title', 200);
        const notes = node('textarea');
        const hold = input('checkbox', '', 0);
        const manual = node('label'); manual.append(hold, ' Hold for manual release after approval');
        const summary = node('pre');
        let reviewed;
        const invalidate = () => { reviewed = undefined; upload.hidden = true; summary.textContent = ''; };
        const review = this.action('Review release package', async () => {
            invalidate();
            const update = mode.value === 'update';
            const data = await this.service.forgePrepare(this.root.value, archive.value, { project: Number(project.value), ...(update ? { fileId: Number(fileId.value) } : {}), displayName: name.value,
                gameVersions: [...versions.selectedOptions].map(option => Number(option.value)).concat(ids.value.trim() ? ids.value.trim().split(/[\s,]+/).map(Number) : []),
                relations: related.value.split(/\r?\n/).filter(line => line.trim()).map(line => {
                    const [type, slug, extra] = line.trim().split(/\s+/);
                    if (!slug || extra) throw new Error('Enter one relation type and project slug per line.');
                    return { type, slug };
                }),
                releaseType: channel.value, changelog: notes.value, manual: hold.checked });
            localStorage.setItem(key(), project.value);
            reviewed = data.key;
            summary.textContent = update ? ['Project ' + data.project + ' · existing file ' + data.metadata.fileID, JSON.stringify(data.metadata, null, 2)].join('\n') : ['Project ' + data.project + ' · ' + data.metadata.releaseType + (hold.checked ? ' · manual release' : ' · publish after approval'),
                data.filename + ' · ' + data.bytes + ' bytes · ' + data.files.length + ' files', 'SHA-256 ' + data.sha256, ...data.files].join('\n');
            upload.textContent = update ? 'Apply reviewed metadata to CurseForge' : 'Upload reviewed release to CurseForge';
            upload.hidden = false;
            return update ? 'Review the changes before updating this file.' : 'Review the files and release details, then upload.';
        });
        const upload = this.action('Upload reviewed release to CurseForge', async () => {
            const ticket = reviewed;
            invalidate();
            const file = await this.service.forgeUpload(ticket, token.value);
            token.value = '';
            return (mode.value === 'update' ? 'CurseForge updated file ' : 'CurseForge accepted file ') + file + ' for project ' + project.value + '.';
        });
        upload.hidden = true;
        this.controls.append(field('Action', mode), field('CurseForge project ID', project), field('File ID', fileId), field('Addon folder or release ZIP', archive),
            field('Author token (this session)', token), load, field('Supported WoW versions', versions), field('Additional CurseForge version IDs', ids), field('Release channel', channel),
            field('Display name', name), field('Changelog (Markdown)', notes), field('Project relations (optional)', related), manual, review, summary, upload);
        mode.onchange = () => {
            const update = mode.value === 'update';
            fileId.parentElement.hidden = !update;
            archive.parentElement.hidden = update;
            manual.hidden = update;
            review.textContent = update ? 'Review file metadata' : 'Review release package';
        };
        mode.onchange();
        this.controls.addEventListener('input', invalidate);
        this.controls.addEventListener('change', invalidate);
        this.root.onchange = () => { loadProject(); archive.value = '.'; };
    }
}

module.exports = { ReleaseTools, gitId, forgeId };
