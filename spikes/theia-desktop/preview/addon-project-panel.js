const { readToc, targets, tocCandidates } = require('./toc');

async function findAddonFolder(fileService, workspace, editor) {
    const resource = editor?.uri ?? workspace.tryGetRoots()[0]?.resource;
    if (resource?.scheme !== 'file') {
        return undefined;
    }
    let folder = editor ? resource.parent : resource;
    const root = workspace.getWorkspaceRootUri(resource) ?? folder;
    for (;;) {
        const stat = await fileService.resolve(folder);
        const children = new Map((stat.children ?? []).filter(file => !file.isDirectory)
            .map(file => [file.name.toLowerCase(), file]));
        const isAddon = targets.some(target => tocCandidates(stat.name, target)
            .some(name => children.has(name.toLowerCase())));
        if (isAddon) {
            return { folder, stat, children };
        }
        if (folder.isEqual(root) || folder.isEqual(folder.parent)) {
            return undefined;
        }
        folder = folder.parent;
    }
}

class AddonProjectPanel {
    constructor(fileService, workspace, models) {
        this.fileService = fileService;
        this.workspace = workspace;
        this.models = models;
        this.revision = 0;

        this.node = document.createElement('details');
        this.node.className = 'studio-addon-project';
        this.summary = document.createElement('summary');
        this.summary.textContent = 'Addon project';
        const controls = document.createElement('div');
        controls.className = 'studio-project-controls';
        const label = document.createElement('label');
        label.textContent = 'WoW target';
        this.selector = document.createElement('select');
        this.selector.className = 'studio-project-target';
        for (const target of targets) {
            this.selector.add(new Option(target.label, target.id));
        }
        this.selector.addEventListener('change', () => this.refresh(this.editor));
        label.append(this.selector);
        this.fileLabel = document.createElement('p');
        this.fileLabel.className = 'studio-project-manifest';
        controls.append(label, this.fileLabel);
        this.status = document.createElement('p');
        this.status.className = 'studio-project-status';
        this.status.setAttribute('role', 'status');
        this.list = document.createElement('ol');
        this.list.className = 'studio-project-files';
        this.list.setAttribute('aria-label', 'Manifest load order');
        this.node.append(this.summary, controls, this.status, this.list);
        this.listener = fileService.onDidFilesChange(event => {
            if (this.project && this.candidates.some(name => event.contains(this.project.folder.resolve(name)))) {
                this.refresh(this.editor);
            }
        });
    }

    selectTarget(targetId) {
        this.selector.value = targetId;
        return this.refresh(this.editor);
    }

    async refresh(editor) {
        this.editor = editor;
        const revision = ++this.revision;
        const target = targets.find(profile => profile.id === this.selector.value) ?? targets[0];
        this.fileLabel.textContent = target.build + ' · ' + target.interface;
        this.status.textContent = 'Looking for the addon manifest…';
        this.summary.textContent = 'Addon project · ' + target.label;
        this.list.replaceChildren();
        try {
            const project = await findAddonFolder(this.fileService, this.workspace, editor);
            if (revision !== this.revision) {
                return;
            }
            this.project = project;
            if (!project) {
                this.status.textContent = 'Open an addon folder with a matching .toc manifest.';
                return;
            }
            this.candidates = tocCandidates(project.stat.name, target);
            const manifest = this.candidates.map(name => project.children.get(name.toLowerCase())).find(Boolean);
            if (!manifest) {
                this.status.textContent = 'No matching .toc manifest for ' + target.label + '.';
                return;
            }
            const buffer = this.models.get(manifest.resource.toString());
            const text = buffer?.getText() ?? (await this.fileService.read(manifest.resource)).value;
            if (revision !== this.revision) {
                return;
            }
            this.renderManifest(readToc(text, target), manifest.name, target);
        } catch (error) {
            if (revision === this.revision) {
                this.status.textContent = 'The addon folder or manifest could not be read. ' + error.message;
            }
        }
    }

    renderManifest(manifest, name, target) {
        this.summary.textContent = (manifest.title || 'Addon project') + ' · ' + target.label;
        this.fileLabel.textContent = name + ' · ' + target.build;
        const status = [];
        if (!manifest.allowed) {
            status.push('The manifest excludes ' + target.label + '.');
        }
        if (manifest.interfaces.includes(target.interface)) {
            status.push('Interface ' + target.interface + ' declared.');
        } else if (manifest.interfaces.length) {
            status.push('Declared ' + manifest.interfaces.join(', ') + '. Expected ' + target.interface + '.');
        } else {
            status.push('No interface version declared. Expected ' + target.interface + '.');
        }
        if (manifest.unresolved) {
            status.push(manifest.unresolved + ' entries contain unresolved directives.');
        }
        this.status.textContent = status.join(' ');
        this.list.replaceChildren(...manifest.files.map(file => {
            const entry = document.createElement('li');
            entry.textContent = file;
            return entry;
        }));
    }

    dispose() {
        this.revision++;
        this.listener.dispose();
    }
}

module.exports = { AddonProjectPanel, findAddonFolder };
