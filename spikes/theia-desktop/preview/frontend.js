const { ContainerModule } = require('@theia/core/shared/inversify');
const { CommandContribution } = require('@theia/core/lib/common/command');
const { CommonMenus } = require('@theia/core/lib/browser/common-menus');
const { MenuContribution } = require('@theia/core/lib/common/menu');
const { QuickInputService } = require('@theia/core/lib/common/quick-pick-service');
const { FrontendApplicationContribution } = require('@theia/core/lib/browser/frontend-application-contribution');
const { WidgetFactory, WidgetManager } = require('@theia/core/lib/browser/widget-manager');
const { ApplicationShell } = require('@theia/core/lib/browser/shell/application-shell');
const { EditorManager } = require('@theia/editor/lib/browser/editor-manager');
const { EditorContextMenu } = require('@theia/editor/lib/browser/editor-menu');
const { FileService } = require('@theia/filesystem/lib/browser/file-service');
const { WorkspaceTrustService } = require('@theia/workspace/lib/browser/workspace-trust-service');
const { WorkspaceService } = require('@theia/workspace/lib/browser/workspace-service');
const { LocalStorageService } = require('@theia/core/lib/browser/storage-service');
const { MonacoTextModelService } = require('@theia/monaco/lib/browser/monaco-text-model-service');
const { FrameXmlPreview, previewId } = require('./frame-preview');
const { configureStudioTheme } = require('./theme');
const { ServiceConnectionProvider } = require('@theia/core/lib/browser/messaging');
const { LlmWidget, llmWidgetId } = require('./llm-widget');
const { AssistantSettingsView, assistantSettingsId } = require('./assistant-settings-view');
const { llmPath } = require('./llm-protocol');
const { DraftReview, draftReviewId } = require('./draft-review');
const { ExistingAddon } = require('./existing-addon');
const { LuaPreviewSources } = require('./lua-preview-sources');
const { luaPreviewPath } = require('./lua-preview-protocol');
const { SnippetLibrary, snippetsPath } = require('./snippet-library');
const { SnippetWidget, snippetWidgetId, selectedCode } = require('./snippet-widget');
const { registerAddonCompletions } = require('./addon-completions');
const { sourcePath } = require('./addon-edits');
const { projectPickerId } = require('./project-picker');
const { ProjectWorkspaceService, createProjectPicker, targetKey, connectionRequest } = require('./project-workspace');
const { targets } = require('./toc');
const { ReleaseTools, gitId, forgeId } = require('./release-tools');
const releaseCommands = [{ id: gitId, label: 'Source Control', category: 'Goblinator' },
    { id: forgeId, label: 'Publish to CurseForge', category: 'Goblinator' }];

const showPreviewCommand = {
    id: 'addonStudio.showFrameXmlPreview',
    label: 'Show FrameXML Preview',
    category: 'Goblinator'
};

const llmCommand = { id: 'addonStudio.openLlm', category: 'Goblinator', label: 'Open LLM Assistant' };
const assistantSettingsCommand = { id: 'addonStudio.openAssistantSettings', category: 'Goblinator', label: 'Open Assistant Settings' };
const snippetsCommand = { id: 'addonStudio.openSnippets', category: 'Goblinator', label: 'Open Snippet Library' };
const captureCommand = { id: 'addonStudio.captureSnippet', category: 'Goblinator', label: 'Save Selection as Snippet' };
const projectsCommand = { id: 'goblinator.openProject', category: 'Goblinator', label: 'Open Project…' };
const LlmService = Symbol('AddonStudioLlmService');
const LuaPreviewService = Symbol('AddonStudioLuaPreviewService');

async function mountLlmSidebar(container) {
    const shell = container.get(ApplicationShell);
    const widget = await container.get(WidgetManager).getOrCreateWidget(llmWidgetId);
    if (shell.getAreaFor(widget) !== 'left') await shell.addWidget(widget, { area: 'left', rank: 220 });
    return widget;
}

async function openLlm(container) {
    const widget = await mountLlmSidebar(container);
    await container.get(ApplicationShell).activateWidget(widget.id);
}

async function openAssistantSettings(container, section) {
    const shell = container.get(ApplicationShell);
    const widget = await container.get(WidgetManager).getOrCreateWidget(assistantSettingsId);
    if (section) widget.showSection(section);
    if (!widget.isAttached) await shell.addWidget(widget, { area: 'main' });
    await shell.activateWidget(widget.id);
}

async function openSnippets(container) {
    const shell = container.get(ApplicationShell);
    const widget = await container.get(WidgetManager).getOrCreateWidget(snippetWidgetId);
    if (!widget.isAttached) await shell.addWidget(widget, { area: 'bottom' });
    await shell.activateWidget(widget.id);
    await widget.refresh();
    return widget;
}

async function showProjects(container) {
    const shell = container.get(ApplicationShell);
    const widget = await container.get(WidgetManager).getOrCreateWidget(projectPickerId);
    if (!widget.isAttached) await shell.addWidget(widget, { area: 'main' });
    await shell.activateWidget(widget.id);
    await widget.refresh();
}

async function showPreview(container) {
    const shell = container.get(ApplicationShell);
    const widget = await container.get(WidgetManager).getOrCreateWidget(previewId);
    if (!widget.isAttached) {
        await shell.addWidget(widget, { area: 'right', rank: 200 });
        const width = Math.min(700, Math.round(shell.node.clientWidth * 0.46));
        if (width > 0) {
            shell.resize(width, 'right');
        }
    }
    await shell.revealWidget(widget.id);
    return widget;
}

function localWorkspaceRoot(container, value) {
    const match = container.get(WorkspaceService).tryGetRoots().find(({ resource }) =>
        resource.scheme === 'file' && resource.toString() === value);
    if (!match) throw new Error('The selected folder is no longer open in this workspace.');
    return match.resource;
}

async function reviewDraft(container, draft, rootValue) {
    const files = draft.files.filter(file => sourcePath(file.name)).map(file => ({ path: file.name, content: file.content }));
    const apiEvidence = await container.get(LlmService).inspectApi({ addon: draft.name, targetId: draft.target.id, files });
    const root = draft.snapshot?.project.folder ?? localWorkspaceRoot(container, rootValue);
    if (!container.get(WorkspaceService).getWorkspaceRootUri(root)) throw new Error('The addon is no longer in this workspace.');
    const shell = container.get(ApplicationShell);
    const widget = await container.get(WidgetManager).getOrCreateWidget(draftReviewId);
    widget.showProposal(draft, root, apiEvidence);
    const expanded = ['right', 'bottom'].filter(area => shell.isExpanded(area));
    if (!widget.isAttached) {
        widget.disposed.connect(() => expanded.forEach(area => shell.expandPanel(area)));
        await shell.addWidget(widget, { area: 'main' });
    }
    await Promise.all(expanded.map(area => shell.collapsePanel(area)));
    await shell.activateWidget(widget.id);
}

module.exports = new ContainerModule((bind, unbind, isBound, rebind) => {
    for (const command of releaseCommands) {
        bind(WidgetFactory).toDynamicValue(({ container }) => ({
            id: command.id, createWidget: () => new ReleaseTools(command.id, container.get(WorkspaceService), container.get(LlmService), container.get(WorkspaceTrustService)),
        })).inSingletonScope();
    }
    rebind(WorkspaceService).to(ProjectWorkspaceService).inSingletonScope();
    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: projectPickerId,
        createWidget: () => createProjectPicker(container, request => container.get(LlmService).publishAddon(request),
            async (targetId, assistant) => {
                await (await showPreview(container)).selectTarget(targetId);
                if (assistant) await openAssistantSettings(container, 'connection');
            }),
    })).inSingletonScope();

    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: previewId,
        createWidget: async () => {
            const workspace = container.get(WorkspaceService);
            await workspace.ready;
            const storage = container.get(LocalStorageService);
            const widget = new FrameXmlPreview(container.get(EditorManager), container.get(FileService), workspace,
                () => openLlm(container), container.get(LuaPreviewService), container.get(LuaPreviewSources), () => openSnippets(container));
            const uri = workspace.workspace?.resource;
            const stored = uri && await storage.getData(targetKey(uri)).catch(() => undefined);
            if (targets.some(target => target.id === stored)) await widget.selectTarget(stored);
            widget.project.selector.addEventListener('change', () => {
                const resource = workspace.workspace?.resource;
                if (resource) storage.setData(targetKey(resource), widget.targetId);
            });
            return widget;
        },
    })).inSingletonScope();

    bind(SnippetLibrary).toDynamicValue(({ container }) =>
        new SnippetLibrary(ServiceConnectionProvider.createProxy(container, snippetsPath))).inSingletonScope();
    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: snippetWidgetId,
        createWidget: () => new SnippetWidget(container.get(SnippetLibrary), container.get(EditorManager)),
    })).inSingletonScope();

    bind(LlmService).toDynamicValue(({ container }) => ServiceConnectionProvider.createProxy(container, llmPath, {
        notifyProgress: update => container.get(WidgetManager).tryGetWidget(llmWidgetId)?.acceptProgress(update),
    })).inSingletonScope();
    bind(LuaPreviewService).toDynamicValue(({ container }) => ServiceConnectionProvider.createProxy(container, luaPreviewPath)).inSingletonScope();

    bind(ExistingAddon).toDynamicValue(({ container }) => new ExistingAddon(
        container.get(FileService), container.get(WorkspaceService), container.get(EditorManager),
        container.get(MonacoTextModelService),
        () => container.get(WidgetManager).tryGetWidget(previewId)?.targetId ?? 'forever',
    )).inSingletonScope();

    bind(LuaPreviewSources).toDynamicValue(({ container }) => new LuaPreviewSources(container.get(FileService),
        container.get(WorkspaceService), container.get(MonacoTextModelService), container.get(ExistingAddon))).inSingletonScope();

    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: llmWidgetId,
        createWidget: () => new LlmWidget(container.get(LlmService), () =>
            container.get(WidgetManager).tryGetWidget(previewId)?.selectedSource(),
        container.get(WorkspaceService), (draft, root) => reviewDraft(container, draft, root), container.get(ExistingAddon),
        section => openAssistantSettings(container, section), container.get(QuickInputService)),
    })).inSingletonScope();

    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: assistantSettingsId,
        createWidget: async () => {
            const chat = await container.get(WidgetManager).getOrCreateWidget(llmWidgetId);
            return new AssistantSettingsView(chat.settingsPages);
        },
    })).inSingletonScope();

    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: draftReviewId,
        createWidget: () => new DraftReview(async (draft, root) => {
            if (draft.snapshot) {
                await container.get(ExistingAddon).approve(draft);
                return;
            }
            localWorkspaceRoot(container, root.toString());
            await container.get(LlmService).publishAddon({
                root: root.toString(), name: draft.name, targetId: draft.target.id, source: draft.source,
            });
        }, async (draft, root) => {
            const preview = await showPreview(container);
            const file = draft.snapshot
                ? root.resolve((draft.files.find(file => file.layout) ?? draft.files[0]).name)
                : root.resolve(draft.name).resolve(draft.name + '.xml');
            const editor = await container.get(EditorManager).open(file);
            preview.watch(editor);
            await preview.selectTarget(draft.target.id);
        }, container.get(LuaPreviewService), container.get(LuaPreviewSources)),
    })).inSingletonScope();

    bind(CommandContribution).toDynamicValue(({ container }) => ({
        registerCommands: commands => {
            for (const command of releaseCommands) commands.registerCommand(command, {
                isEnabled: () => container.get(WorkspaceService).opened,
                execute: async () => {
                    const shell = container.get(ApplicationShell);
                    const widget = await container.get(WidgetManager).getOrCreateWidget(command.id);
                    if (!widget.isAttached) await shell.addWidget(widget, { area: 'main' });
                    await shell.activateWidget(widget.id);
                },
            });
            commands.registerCommand(showPreviewCommand, { execute: () => showPreview(container) });
            commands.registerCommand(llmCommand, { execute: () => openLlm(container) });
            commands.registerCommand(assistantSettingsCommand, { execute: () => openAssistantSettings(container) });
            commands.registerCommand(snippetsCommand, { execute: () => openSnippets(container) });
            commands.registerCommand(projectsCommand, { execute: () => showProjects(container) });
            commands.registerCommand(captureCommand, {
                isEnabled: () => !!selectedCode(container.get(EditorManager)),
                execute: async () => {
                    const draft = selectedCode(container.get(EditorManager));
                    (await openSnippets(container)).capture(draft);
                },
            });
        }
    })).inSingletonScope();

    bind(MenuContribution).toConstantValue({
        registerMenus: menus => {
            for (const command of releaseCommands) menus.registerMenuAction(CommonMenus.FILE_OPEN, { commandId: command.id, label: command.label });
            menus.registerMenuAction(EditorContextMenu.MODIFICATION, { commandId: captureCommand.id, label: captureCommand.label });
            menus.registerMenuAction(CommonMenus.FILE_OPEN, { commandId: projectsCommand.id, label: projectsCommand.label, order: 'a00' });
        },
    });

    bind(FrontendApplicationContribution).toDynamicValue(({ container }) => ({
        configure: () => {
            configureStudioTheme(container);
            const library = container.get(SnippetLibrary);
            const completions = registerAddonCompletions(library);
            library.refresh().catch(() => {});
            window.addEventListener('pagehide', () => completions.forEach(item => item.dispose()), { once: true });
        },
        onDidInitializeLayout: async () => {
            const workspace = container.get(WorkspaceService);
            await workspace.ready;
            if (!workspace.opened) {
                await showProjects(container);
                return;
            }
            container.get(WidgetManager).tryGetWidget(projectPickerId)?.dispose();
            await mountLlmSidebar(container);
            await showPreview(container);
            const requested = window.sessionStorage.getItem(connectionRequest);
            window.sessionStorage.removeItem(connectionRequest);
            if (requested && requested === workspace.workspace?.resource.toString()) {
                await openAssistantSettings(container, 'connection');
            }
        },
        onWillStop: () => {
            const write = container.get(WidgetManager).tryGetWidget(llmWidgetId)?.draftWrite;
            if (write) return { reason: 'Saving the chat draft', action: async () => { await write; return true; } };
        },
    })).inSingletonScope();
});
