const { injectable } = require('@theia/core/shared/inversify');
const { FileUri } = require('@theia/core/lib/common/file-uri');
const { FileDialogService } = require('@theia/filesystem/lib/browser/file-dialog/file-dialog-service');
const { WorkspaceFileService } = require('@theia/workspace/lib/common/workspace-file-service');
const { WorkspaceService } = require('@theia/workspace/lib/browser/workspace-service');
const { LocalStorageService } = require('@theia/core/lib/browser/storage-service');
const { draftOptions } = require('./addon-draft');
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

function createProjectPicker(container, publishAddon) {
    const workspace = container.get(WorkspaceService);
    const dialogs = container.get(FileDialogService);
    const workspaceFiles = container.get(WorkspaceFileService);
    const storage = container.get(LocalStorageService);
    const open = async uri => {
        if (!uri) return;
        if (workspace.workspace?.resource.isEqual(uri)) picker.dispose();
        else await workspace.openWorkspace(uri, { preserveWindow: true });
    };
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
        chooseParent: () => folderDialog('Choose a parent folder'),
        create: async (name, targetId, parent) => {
            draftOptions(name, targetId);
            if (!/^(?:[A-Za-z]:[\\/]|\\\\[^\\]|\/)/.test(parent)) throw new Error('Choose an existing parent folder using its full path.');
            const root = FileUri.create(parent);
            await publishAddon({ root: root.toString(), name, targetId, source: starter(name) });
            const uri = root.resolve(name);
            await storage.setData(targetKey(uri), targetId);
            await open(uri);
        },
    });
    return picker;
}

module.exports = { ProjectWorkspaceService, createProjectPicker, targetKey };
