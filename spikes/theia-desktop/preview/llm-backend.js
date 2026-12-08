const { ContainerModule } = require('@theia/core/shared/inversify');
const { ConnectionHandler, RpcConnectionHandler } = require('@theia/core/lib/common/messaging');
const { sourceControl } = require('./source-control');
const { CurseForge } = require('./curseforge');
const { complete } = require('./llm-service');
const { publishAddon } = require('./addon-publish');
const { llmPath } = require('./llm-protocol');
const { LuaPreviews, sourceBundle } = require('./lua-preview-service');
const { lookupApi, compareApi, sourceEvidence, targetProfiles } = require('./wow-api');
const { searchGuides } = require('./assistant-local-tools');
const { luaPreviewPath } = require('./lua-preview-protocol');
const { EnvVariablesServer } = require('@theia/core/lib/common/env-variables');
const { join } = require('node:path');
const { fileURLToPath } = require('node:url');
const { SnippetStore } = require('./snippet-store');
const { snippetsPath } = require('./snippet-library');
const { AssistantConfig } = require('./assistant-config');
const { inspectServer } = require('./assistant-mcp');
const { AssistantChatStore } = require('./assistant-chat-store');
const { WindowsProviderCredentials } = require('./windows-provider-credentials');

module.exports = new ContainerModule(bind => {
    bind(SnippetStore).toDynamicValue(({ container }) => new SnippetStore(async () =>
        join(fileURLToPath(await container.get(EnvVariablesServer).getConfigDirUri()), 'addon-studio-snippets.json'))).inSingletonScope();
    bind(ConnectionHandler).toDynamicValue(({ container }) => new RpcConnectionHandler(snippetsPath, () => ({
        list: () => container.get(SnippetStore).list(),
        save: draft => container.get(SnippetStore).save(draft),
        remove: id => container.get(SnippetStore).remove(id),
    }))).inSingletonScope();
    bind(AssistantConfig).toDynamicValue(({ container }) => {
        const profileFile = async () => join(fileURLToPath(await container.get(EnvVariablesServer).getConfigDirUri()), 'addon-studio-assistant.json');
        return new AssistantConfig(profileFile, new WindowsProviderCredentials(profileFile));
    }).inSingletonScope();
    bind(AssistantChatStore).toDynamicValue(({ container }) => new AssistantChatStore(async () =>
        join(fileURLToPath(await container.get(EnvVariablesServer).getConfigDirUri()), 'addon-studio-chats.sqlite'))).inSingletonScope();
    bind(ConnectionHandler).toDynamicValue(({ container }) => new RpcConnectionHandler(llmPath, client => {
        const config = container.get(AssistantConfig);
        const chats = container.get(AssistantChatStore);
        const forge = new CurseForge();
        let active;
        let discovery;
        client.onDidCloseConnection(() => { active?.controller.abort(); discovery?.abort(); });
        return {
            sourceControl,
            forgeVersions: token => forge.versions(token),
            forgePrepare: (root, input, draft) => forge.prepare(root, input, draft),
            forgeUpload: (key, token) => forge.upload(key, token),
            openChat: (workspace, id) => chats.openChat(workspace, id),
            listChats: (workspace, archived) => chats.list(workspace, archived),
            setChatPinned: (workspace, id, pinned) => chats.setPinned(workspace, id, pinned),
            setChatArchived: (workspace, id, archived) => chats.setArchived(workspace, id, archived),
            renameChat: (workspace, id, title) => chats.rename(workspace, id, title),
            deleteChat: (workspace, id) => chats.remove(workspace, id),
            earlierChatTurns: (workspace, id, before) => chats.earlier(workspace, id, before),
            saveChatDraft: (workspace, id, draft, targetId) => chats.saveDraft(workspace, id, draft, targetId),
            async complete(request) {
                if (active) throw new Error('An assistant request is already running.');
                const controller = new AbortController();
                active = { id: request?.requestId, controller };
                let saved;
                let partial = '';
                let checkpointAt = 0;
                try {
                    if (request?.providerProfileId && request.key === '') {
                        const key = await config.readProviderKey(request.providerProfileId, request);
                        controller.signal.throwIfAborted();
                        request = { ...request, key };
                    }
                    const entries = request?.kind === 'test' ? [] : await config.list();
                    if (request?.kind === 'ask') {
                        controller.signal.throwIfAborted();
                        saved = await chats.begin(request.chatWorkspace, request.chatId, request.requestId, request.prompt, request.targetId);
                        request = { ...request, history: saved.history };
                    }
                    const reply = await complete(request, fetch, {
                        entries, signal: controller.signal,
                        onProgress: typeof request?.requestId === 'string' && request.requestId.length <= 80
                            ? update => {
                                if (saved && update.kind === 'text') {
                                    partial += update.delta;
                                    if (Date.now() >= checkpointAt) {
                                        checkpointAt = Date.now() + 750;
                                        chats.saveReply(request.chatId, request.requestId, partial, false).catch(() => {});
                                    }
                                }
                                return client.notifyProgress({ requestId: request.requestId, ...update }).catch(() => {});
                            }
                            : undefined,
                    });
                    if (saved) {
                        controller.signal.throwIfAborted();
                        await chats.saveReply(request.chatId, request.requestId, reply.text, true);
                        reply.chatTitle = saved.chat.title;
                    }
                    return reply;
                } catch (error) {
                    if (saved && partial) await chats.saveReply(request.chatId, request.requestId, partial, false);
                    throw error;
                } finally {
                    active = undefined;
                }
            },
            cancel: id => { if (active && active.id === id) active.controller.abort(); },
            listAssistantSettings: () => config.list(),
            listWowProfiles: () => targetProfiles(),
            compareWowApi: query => compareApi(query),
            searchWowGuides: query => {
                if (typeof query !== 'string' || !query.trim() || query.length > 120) throw new Error('Enter a reference search of up to 120 characters.');
                return searchGuides(query);
            },
            saveAssistantSetting: draft => config.save(draft),
            removeAssistantSetting: id => config.remove(id),
            hasProviderKey: async id => Boolean(await config.readProviderKey(id)),
            saveProviderKey: (id, value, connection) => config.saveProviderKey(id, value, connection),
            forgetProviderKey: async id => { await config.forgetProviderKey(id); },
            async inspectMcp(id, key) {
                if (discovery) throw new Error('MCP discovery is already running.');
                discovery = new AbortController();
                try {
                    const server = (await config.list()).find(entry => entry.id === id && entry.type === 'mcp');
                    if (!server) throw new Error('Save the MCP server before inspecting it.');
                    return await inspectServer(server, key, AbortSignal.any([discovery.signal, AbortSignal.timeout(15000)]));
                } finally {
                    discovery = undefined;
                }
            },
            lookupApi: request => lookupApi(request),
            inspectApi: request => {
                const { target, files } = sourceBundle(request);
                return sourceEvidence(target.id, files);
            },
            publishAddon: request => publishAddon(request),
        };
    })).inSingletonScope();
    bind(ConnectionHandler).toConstantValue(new RpcConnectionHandler(luaPreviewPath, client => {
        const previews = new LuaPreviews();
        client.onDidCloseConnection(() => previews.dispose());
        return {
            start: (slot, token, source) => previews.start(slot, token, source),
            interact: (slot, token, event) => previews.interact(slot, token, event),
            stop: (slot, token) => previews.stop(slot, token),
        };
    }));
});
