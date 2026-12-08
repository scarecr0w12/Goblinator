const { injectable } = require('@theia/core/shared/inversify');
const { FileUri } = require('@theia/core/lib/common/file-uri');
const { FileDialogService } = require('@theia/filesystem/lib/browser/file-dialog/file-dialog-service');
const { WorkspaceFileService } = require('@theia/workspace/lib/common/workspace-file-service');
const { WorkspaceService } = require('@theia/workspace/lib/browser/workspace-service');
const { LocalStorageService } = require('@theia/core/lib/browser/storage-service');
const { draftOptions } = require('./addon-draft');
const { FileService } = require('@theia/filesystem/lib/browser/file-service');
const { targets, tocCandidates } = require('./toc');
const connectionRequest = 'goblinator.setup.connectionWorkspace';
const { ProjectPicker } = require('./project-picker');

class ProjectWorkspaceService extends WorkspaceService {
    async getDefaultWorkspaceUri() {
        // An explicit Electron launch or workspace switch carries its location in the fragment.
        return window.location.hash ? super.getDefaultWorkspaceUri() : undefined;
    }
}
injectable()(ProjectWorkspaceService);

function targetKey(uri) {
    return `goblinator.project-target:${uri.toString()}`;
}

function starter(name) {
    return {
        summary: 'Starter addon project',
        xml: [
            '<Ui xmlns="http://www.blizzard.com/wow/ui/">',
            `    <Frame name="${name}Frame" parent="UIParent">`,
            '        <Size x="320" y="160" />',
            '        <Anchors><Anchor point="CENTER" /></Anchors>',
            '        <Frames>',
            '            <Button parentKey="Example" inherits="UIPanelButtonTemplate" text="Try me">',
            '                <Size x="100" y="28" />',
            '                <Anchors><Anchor point="CENTER" /></Anchors>',
            '                <Scripts><OnClick function="' + name + '_ExampleClick" /></Scripts>',
            '            </Button>',
            '        </Frames>',
            '    </Frame>',
            '</Ui>',
        ].join('\n'),
        lua: 'function ' + name + '_ExampleClick(self)\n    self:SetText("Clicked")\nend',
    };
}

function createProjectPicker(container, publishAddon, configureCurrent) {
    const workspace = container.get(WorkspaceService);
    const dialogs = container.get(FileDialogService);
    const workspaceFiles = container.get(WorkspaceFileService);
    const storage = container.get(LocalStorageService);
    const open = async uri => {
        if (!uri) return;
        if (workspace.workspace?.resource.isEqual(uri)) picker.dispose();
        else await workspace.openWorkspace(uri, { preserveWindow: true });
    };
    async function enterProject(uri, targetId, assistant) {
        await storage.setData(targetKey(uri), targetId);
        if (workspace.workspace?.resource.isEqual(uri)) {
            picker.dispose();
            await configureCurrent(targetId, assistant);
            return;
        }
        if (assistant) window.sessionStorage.setItem(connectionRequest, uri.toString());
        try {
            await open(uri);
        } catch (error) {
            window.sessionStorage.removeItem(connectionRequest);
            throw error;
        }
    }
    const folderDialog = title => dialogs.showOpenDialog({ title, canSelectFolders: true, canSelectFiles: false },
        workspace.tryGetRoots()[0]);
    const picker = new ProjectPicker({
        hasProject: workspace.opened,
        recent: () => workspace.recentWorkspaces(),
        openRecent: open,
        openFolder: async () => open(await folderDialog('Open addon folder')),
        openWorkspaceFile: async () => open(await dialogs.showOpenDialog({
            title: 'Open workspace file', canSelectFiles: true, canSelectFolders: false, disableAllFilesFilter: true,
            filters: { 'Workspace files': workspaceFiles.getWorkspaceFileExtensions() },
        }, workspace.tryGetRoots()[0])),
        chooseFolder: importing => folderDialog(importing ? 'Choose the addon development folder' : 'Choose a parent folder'),
        importAddon: async (folder, id, assistant) => {
            const target = targets.find(profile => profile.id === id);
            if (!target || !/^(?:[A-Za-z]:[\\/]|\\\\[^\\]|\/)/.test(folder)) throw new Error('Choose an addon folder and a WoW target.');
            const uri = FileUri.create(folder);
            const stat = await container.get(FileService).resolve(uri);
            const names = new Set((stat.children ?? []).filter(item => item.isFile).map(item => item.name.toLowerCase()));
            if (!stat.isDirectory || !tocCandidates(uri.path.base, target).some(name => names.has(name.toLowerCase()))) {
                throw new Error('No matching addon manifest for ' + target.label + ' in this folder. Choose the addon folder or change the target.');
            }
            await enterProject(uri, id, assistant);
        },
        create: async (name, targetId, parent, assistant) => {
            draftOptions(name, targetId);
            if (!/^(?:[A-Za-z]:[\\/]|\\\\[^\\]|\/)/.test(parent)) throw new Error('Choose an existing parent folder using its full path.');
            const root = FileUri.create(parent);
            await publishAddon({ root: root.toString(), name, targetId, source: starter(name) });
            const uri = root.resolve(name);
            await enterProject(uri, targetId, assistant);
        },
    });
    return picker;
}

module.exports = { ProjectWorkspaceService, createProjectPicker, targetKey, connectionRequest };
