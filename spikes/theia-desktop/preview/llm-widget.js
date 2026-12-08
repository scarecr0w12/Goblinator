const { BaseWidget } = require('@theia/core/lib/browser/widgets/widget');
const { decodeDraft, draftOptions, validateDraft } = require('./addon-draft');
const { targets } = require('./toc');
const { button, field, input, node } = require('./llm-elements');
const { ExistingFiles } = require('./existing-files');
const { maxEditFiles, validateAddonEdits } = require('./addon-edits');
const { evidencePanel, showEvidence } = require('./api-evidence');
const { AssistantSettings, select, check } = require('./assistant-settings');
const { AssistantControls, showActivity } = require('./assistant-controls');
const { referenceBrowser, toolsPage } = require('./assistant-reference-view');
const { localTools } = require('./assistant-tool-catalog');
const { ChatTranscript, LiveToolActivity } = require('./chat-transcript');
const { pickChat, promptChatTitle, confirmDeleteChat } = require('./chat-history-picker');
const { providers } = require('./assistant-options');
require('./assistant-chat.css');

const llmWidgetId = 'addon-studio.llm-assistant';

const modeLabels = { ask: 'Ask', draft: 'Build', edit: 'Edit' };
const sendLabels = { ask: 'Send', draft: 'Generate proposal', edit: 'Propose edits' };

function iconButton(label, icon, action) {
    const control = button('', action);
    control.classList.add('studio-chat-icon');
    control.title = label;
    control.setAttribute('aria-label', label);
    const glyph = node('span', 'codicon codicon-' + icon);
    glyph.setAttribute('aria-hidden', 'true');
    control.append(glyph);
    return control;
}

class LlmWidget extends BaseWidget {
    constructor(service, selectedSource, workspace, review, existing, openSettings, quickInput) {
        super();
        this.id = llmWidgetId;
        this.title.label = 'LLM Assistant';
        this.title.caption = 'LLM Assistant';
        this.title.closable = false;
        this.title.iconClass = 'codicon codicon-sparkle';
        this.node.classList.add('studio-llm');
        this.service = service;
        this.selectedSource = selectedSource;
        this.workspace = workspace;
        this.review = review;
        this.existing = existing;
        this.openSettings = openSettings;
        this.quickInput = quickInput;
        this.generation = 0;
        this.modePrompts = { ask: '', draft: '', edit: '' };
        this.modeTargets = {};

        this.endpoint = input('url', 'http://127.0.0.1:11434/v1', 2048);
        this.endpoint.value = 'http://127.0.0.1:11434/v1';
        this.model = input('text', 'Model ID', 160);
        this.key = input('password', 'Leave blank for a local model', 2048);
        this.key.oninput = () => this.updateProviderKeyActions();
        this.saveKey = button('Save API key', () => this.changeProviderKey(false));
        this.forgetKey = button('Forget saved key', () => this.changeProviderKey(true));
        this.provider = select(Object.fromEntries(Object.entries(providers).map(([id, value]) => [id, value.label])), 'Model provider');
        this.test = button('Test connection', () => this.send('test'));
        this.reset = button('Disconnect', () => this.clearConnection());
        this.streaming = check('Stream chat responses');
        this.streaming.control.checked = true;
        const connection = node('div', 'studio-llm-settings');
        connection.append(field('Provider', this.provider), field('Base URL', this.endpoint), field('Model', this.model),
            field('API key', this.key), this.test, this.reset);
        this.connectionStatus = node('p', 'studio-llm-connection-status', 'Select a saved provider to store its API key securely.');
        this.connectionStatus.setAttribute('role', 'status');
        this.status = node('p', 'studio-llm-status');
        this.status.setAttribute('role', 'status');

        this.modeButtons = [
            button('Ask a question', () => this.setMode('ask')),
            button('Build an addon', () => this.setMode('draft')),
            button('Edit existing addon', () => this.setMode('edit')),
        ];
        const modes = node('div', 'studio-llm-actions studio-llm-modes');
        modes.setAttribute('role', 'group');
        modes.setAttribute('aria-label', 'Assistant mode');
        modes.append(...this.modeButtons);
        this.name = input('text', 'e.g. QuestNotes', 48);
        this.target = node('select');
        this.target.replaceChildren(...targets.map(target => new Option(target.label, target.id)));
        this.target.value = existing.target();
        this.root = node('select');
        this.project = node('div', 'studio-llm-settings studio-llm-project');
        this.nameField = field('Addon folder name', this.name);
        this.rootField = field('Workspace folder', this.root);
        this.project.append(this.nameField, field('WoW target', this.target), this.rootField);
        this.existingFiles = new ExistingFiles(() => existing.list());
        this.toDispose.push(workspace.onWorkspaceChanged(() => {
            this.updateRoots();
            if (this.mode === 'edit' && !this.pending) this.existingFiles.reload();
            this.refreshContext();
            this.restoreWorkspaceChat();
        }));
        this.updateRoots();

        this.prompt = node('textarea', 'studio-llm-prompt');
        this.prompt.placeholder = 'Ask about your addon…';
        this.prompt.maxLength = 8000;
        this.prompt.rows = 3;
        this.prompt.setAttribute('aria-label', 'Prompt');
        this.attach = node('input');
        this.attach.type = 'checkbox';
        this.attachment = node('label', 'studio-llm-attach');
        this.attachment.append(this.attach, document.createTextNode(' Include selected widget and its children'));
        this.sendButton = button('Send', () => this.send(this.mode));
        this.sendButton.classList.add('studio-chat-send');
        this.stop = button('Stop request', () => this.stopRequest());
        this.stop.hidden = true;
        this.newChat = iconButton('New chat', 'add', () => {
            if (!this.historyOpen) this.openChat(null, true);
        });
        this.settingsButton = iconButton('Open Assistant Settings', 'settings-gear', () => this.openSettings());
        this.modeLabel = node('span', 'studio-chat-mode');
        this.chatTitle = node('span', 'studio-chat-title', 'New chat');
        this.historyButton = iconButton('Show chat history', 'chevron-down', () => this.showChatHistory());
        this.historyButton.classList.add('studio-chat-history-button');
        this.historyButton.prepend(this.chatTitle);
        const header = node('div', 'studio-chat-toolbar');
        header.append(this.modeLabel, this.historyButton, this.newChat, this.settingsButton);
        const actions = node('div', 'studio-chat-actions');
        actions.append(this.stop, this.sendButton);
        const composer = node('div', 'studio-chat-composer');
        composer.append(this.prompt, this.status, actions);
        this.exchanges = node('div', 'studio-chat-exchanges');
        this.exchanges.setAttribute('role', 'log');
        this.exchanges.setAttribute('aria-label', 'Conversation');
        this.exchanges.setAttribute('aria-relevant', 'additions');
        this.apiQuery = input('search', 'e.g. C_Spell.GetSpellInfo', 120);
        this.apiQuery.setAttribute('aria-label', 'WoW API symbol or namespace');
        const lookupForm = node('form', 'studio-llm-actions');
        this.lookupButton = node('button', 'studio-author-button', 'Look up API');
        this.lookupButton.type = 'submit';
        lookupForm.append(this.apiQuery, this.lookupButton);
        lookupForm.onsubmit = event => { event.preventDefault(); this.lookupApi(); };
        this.lookupStatus = node('p');
        this.lookupStatus.setAttribute('role', 'status');
        this.lookupResult = evidencePanel('Lookup results');
        this.modelEvidence = evidencePanel('API references used in this request');
        this.apiTarget = node('p', 'studio-api-lookup-target');
        const lookup = node('div', 'studio-api-lookup');
        lookup.append(this.apiTarget, lookupForm, this.lookupStatus, this.lookupResult);
        this.target.onchange = () => { this.clearLookup(); this.clearActivity(); this.saveChatDraft(); };
        this.apiQuery.oninput = () => this.clearLookup();
        this.controls = new AssistantControls(agent => {
            this.clearActivity();
            if (agent.mode !== 'any') this.setMode(agent.mode);
        }, text => {
            const start = this.prompt.selectionStart;
            const end = this.prompt.selectionEnd;
            if (this.prompt.value.length - (end - start) + text.length > this.prompt.maxLength) {
                this.status.textContent = 'The combined prompt exceeds 8,000 characters.';
                return;
            }
            this.prompt.setRangeText(text, start, end, 'end');
            this.saveChatDraft();
            this.prompt.focus();
        }, profile => profile ? this.useProvider(profile) : this.clearConnection());
        const synchronize = (entries, source) => {
            const previous = this.controls.profile.value;
            for (const pane of this.settingEditors) if (pane !== source) pane.setEntries(entries);
            this.refreshContext();
            if (previous && !this.controls.profile.value) this.clearConnection();
            const profile = entries.find(entry => entry.type === 'provider' && entry.id === previous);
            if (profile && (this.endpoint.value !== profile.endpoint || this.provider.value !== profile.provider ||
                this.model.value !== profile.model)) this.useProvider(profile);
        };
        const editorFor = types => new AssistantSettings(service, () => this.localRoots(), () => this.openMarkdown(), synchronize, types);
        this.settings = editorFor(['agent', 'rule', 'skill', 'prompt']);
        const providersEditor = editorFor(['provider']);
        const mcpEditor = editorFor(['mcp']);
        this.settingEditors = [this.settings, providersEditor, mcpEditor];
        this.activity = node('details', 'studio-assistant-activity');
        this.activity.hidden = true;
        this.liveTools = new LiveToolActivity();
        this.transcript = node('div', 'studio-chat-transcript');
        this.earlierButton = button('Load earlier messages', () => this.loadEarlierTurns());
        this.earlierButton.classList.add('studio-chat-earlier');
        this.earlierButton.hidden = true;
        this.transcript.append(this.earlierButton, this.exchanges, this.liveTools.node, this.modelEvidence, this.activity);
        this.chat = new ChatTranscript(this.transcript, this.exchanges);
        this.root.onchange = () => this.refreshContext();
        this.prompt.oninput = () => this.saveChatDraft();
        this.prompt.onkeydown = event => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                this.send(this.mode);
            }
        };
        const connectionPage = node('div', 'studio-assistant-connection-options');
        const keyActions = node('div', 'studio-llm-actions');
        keyActions.append(this.saveKey, this.forgetKey);
        connectionPage.append(this.controls.providerField, connection, keyActions, this.streaming.wrapper, this.connectionStatus,
            node('h2', '', 'Manage provider profiles'), providersEditor.node);
        const taskPage = node('div', 'studio-assistant-task-options');
        taskPage.append(modes, this.project, this.attachment, this.existingFiles.node, this.controls.node);
        this.settingsPages = { connection: connectionPage, task: taskPage, library: this.settings.node,
            tools: toolsPage(mcpEditor.node), api: referenceBrowser(service, lookup, this.apiQuery,
                () => this.mode === 'edit' ? this.existing.target() : this.target.value) };
        this.node.append(header, this.transcript, composer);
        this.setMode('ask');
        this.setPending(false);
        workspace.ready.then(() => this.restoreWorkspaceChat());
        service.listAssistantSettings().then(entries => {
            if (this.isDisposed) return;
            synchronize(entries);
            const profiles = entries.filter(entry => entry.type === 'provider');
            if (profiles.length === 1 && !this.model.value && !this.key.value) {
                this.controls.profile.value = profiles[0].id;
                this.useProvider(profiles[0]);
            }
        }).catch(error => {
            for (const editor of this.settingEditors) editor.status.textContent = error.message || 'Could not load assistant settings.';
        });
        this.provider.onchange = () => this.useProvider(providers[this.provider.value], true);
        this.endpoint.oninput = () => { this.key.value = ''; this.manualConnection(); };
        this.model.oninput = () => this.manualConnection();
    }

    restoreWorkspaceChat() {
        if (this.isDisposed) return;
        const workspace = this.workspace.workspace?.resource.toString() || 'empty';
        if (workspace === this.chatWorkspace && (this.chatState || this.loadingChat)) return;
        if (this.pending) {
            this.restoreAfterRequest = true;
            this.stopRequest();
            return;
        }
        this.chatWorkspace = workspace;
        this.chatState = undefined;
        this.chat.restore([]);
        this.modePrompts.ask = '';
        this.chatTitle.textContent = 'New chat';
        if (this.mode === 'ask') this.prompt.value = '';
        this.openChat();
    }

    async openChat(id, focus = false) {
        if (this.isDisposed || this.pending || !this.chatWorkspace) return;
        const workspace = this.chatWorkspace;
        const load = Symbol();
        this.loadingChat = load;
        this.setPending(false);
        try {
            await this.draftWrite;
            if (this.loadingChat !== load) return;
            const { turns, ...chat } = await this.service.openChat(workspace, id);
            if (this.isDisposed || this.loadingChat !== load) return;
            this.chatState = chat;
            this.modePrompts.ask = chat.draft;
            if (this.mode === 'ask') {
                this.prompt.value = chat.draft;
                this.target.value = chat.targetId || this.existing.target();
                this.clearLookup();
            }
            this.attach.checked = false;
            this.chatTitle.textContent = chat.title || 'New chat';
            this.clearActivity();
            this.chat.restore(turns);
        } catch (error) {
            if (this.loadingChat === load) this.status.textContent = error.message || 'Could not open chat history.';
        } finally {
            if (!this.isDisposed && this.loadingChat === load) {
                this.loadingChat = undefined;
                this.setPending(false);
                if (focus && this.mode === 'ask') this.prompt.focus();
            }
        }
    }

    async showChatHistory() {
        if (this.historyOpen || this.pending || this.loadingChat || !this.chatWorkspace) return;
        if (!this.chatState) return this.openChat();
        this.historyOpen = true;
        const workspace = this.chatWorkspace;
        const isCurrent = () => !this.isDisposed && workspace === this.chatWorkspace && this.mode === 'ask';
        let filter = '';
        let archived = false;
        try {
            while (isCurrent()) {
                await this.draftWrite;
                const chats = await this.service.listChats(workspace, archived);
                if (!isCurrent()) return;
                const { selected, action, filter: search } = await pickChat(this.quickInput, chats, this.chatState.id, archived, filter);
                if (!isCurrent()) return;
                if (selected) {
                    if (archived) await this.service.setChatArchived(workspace, selected.id, false);
                    if (isCurrent() && selected.id !== this.chatState.id) await this.openChat(selected.id, true);
                    return;
                }
                if (!action) return;
                filter = search;
                const { item } = action;
                switch (action.kind) {
                case 'toggle-view':
                    archived = !archived;
                    filter = '';
                    break;
                case 'pin':
                case 'unpin':
                    await this.service.setChatPinned(workspace, item.id, action.kind === 'pin');
                    break;
                case 'archive':
                case 'restore':
                    await this.service.setChatArchived(workspace, item.id, action.kind === 'archive');
                    if (isCurrent() && action.kind === 'archive' && this.chatState.id === item.id) await this.openChat();
                    filter = '';
                    break;
                case 'rename': {
                    const title = await promptChatTitle(item.label);
                    if (!isCurrent()) return;
                    if (title === undefined || title.trim() === item.label) continue;
                    const saved = await this.service.renameChat(workspace, item.id, title);
                    if (isCurrent() && this.chatState.id === item.id) this.chatTitle.textContent = this.chatState.title = saved;
                    filter = '';
                    break;
                }
                case 'delete': {
                    const confirmed = await confirmDeleteChat(item.label);
                    if (!isCurrent()) return;
                    if (!confirmed) continue;
                    await this.service.deleteChat(workspace, item.id);
                    if (isCurrent() && this.chatState.id === item.id) await this.openChat();
                    filter = '';
                    break;
                }
                }
            }
        } catch (error) {
            if (isCurrent()) this.status.textContent = error.message || 'Could not update chat history.';
        } finally {
            this.historyOpen = false;
        }
    }

    async loadEarlierTurns() {
        const chat = this.chatState;
        if (!chat?.before || this.earlierButton.disabled) return;
        this.earlierButton.disabled = true;
        try {
            const page = await this.service.earlierChatTurns(this.chatWorkspace, chat.id, chat.before);
            if (chat !== this.chatState) return;
            chat.before = page.before;
            this.chat.prepend(page.turns);
        } catch (error) {
            if (chat === this.chatState) this.status.textContent = error.message || 'Could not load earlier messages.';
        } finally {
            this.earlierButton.disabled = false;
            this.updateChatControls();
        }
    }

    saveChatDraft() {
        if (this.mode !== 'ask' || !this.chatState || this.loadingChat) return;
        const chat = this.chatState;
        const draft = this.prompt.value;
        const targetId = this.target.value;
        if (chat.draft === draft && chat.targetId === targetId) return;
        chat.draft = draft;
        chat.targetId = targetId;
        this.queuedDraft = { chat, workspace: this.chatWorkspace, draft, targetId };
        this.draftWrite ??= Promise.resolve().then(() => this.writeChatDrafts());
    }

    async writeChatDrafts() {
        while (this.queuedDraft) {
            const { chat, workspace, draft, targetId } = this.queuedDraft;
            this.queuedDraft = undefined;
            try {
                await this.service.saveChatDraft(workspace, chat.id, draft, targetId);
            } catch {
                if (chat === this.chatState) this.status.textContent = 'Could not save this chat draft.';
            }
        }
        this.draftWrite = undefined;
    }

    updateChatControls() {
        const ask = this.mode === 'ask';
        this.earlierButton.hidden = !ask || !this.chatState?.before;
        this.newChat.disabled = this.pending || !!this.loadingChat || !this.chatWorkspace;
        this.historyButton.disabled = this.newChat.disabled;
        this.prompt.disabled = this.pending || (ask && (!this.chatState || !!this.loadingChat));
        this.sendButton.disabled = this.prompt.disabled;
    }

    localRoots() {
        return this.workspace.tryGetRoots().filter(root => root.resource.scheme === 'file');
    }

    scope(kind = this.mode, snapshot) {
        if (kind === 'draft') return this.root.value;
        const uri = snapshot?.project.folder ?? this.existing.editors.currentEditor?.editor?.uri;
        return (uri && this.workspace.getWorkspaceRootUri(uri)?.toString()) || this.localRoots()[0]?.resource.toString() || '';
    }

    openMarkdown() {
        const editor = this.existing.editors.currentEditor?.editor;
        if (editor && /\.(md|txt)$/i.test(editor.uri.path.base)) {
            return { text: editor.document.getText(), name: editor.uri.path.base.replace(/\.[^.]+$/, '') };
        }
    }

    refreshContext() {
        if (!this.controls) return;
        this.contextScope = this.scope();
        this.controls.refresh(this.settings?.entries ?? [], this.contextScope, this.mode);
    }

    useProvider(profile, manual = false) {
        this.provider.value = profile.provider ?? this.provider.value;
        this.endpoint.value = profile.endpoint;
        this.model.value = profile.model ?? '';
        this.key.value = '';
        this.clearActivity();
        if (manual) this.controls.profile.value = '';
        const status = 'Enter a key if this provider requires one.';
        this.connectionStatus.textContent = status;
        this.updateProviderKeyActions();
        if (!manual) this.service.hasProviderKey(profile.id).then(saved => {
            if (saved && this.controls.profile.value === profile.id && this.connectionStatus.textContent === status) {
                this.connectionStatus.textContent = 'Using the encrypted API key saved for this provider.';
            }
        }).catch(() => {});
    }

    manualConnection() {
        this.controls.profile.value = '';
        this.clearActivity();
        this.connectionStatus.textContent = 'Connection settings changed.';
        this.updateProviderKeyActions();
    }

    updateProviderKeyActions() {
        const profile = this.controls.profile.value;
        this.saveKey.hidden = this.forgetKey.hidden = !profile;
        this.forgetKey.disabled = !profile || this.pending || this.keyStoreBusy;
        this.saveKey.disabled = this.forgetKey.disabled || !this.key.value.trim();
    }

    async changeProviderKey(forget) {
        const id = this.controls.profile.value;
        if (!id || this.pending || this.keyStoreBusy) return;
        this.keyStoreBusy = true;
        this.setPending(false);
        try {
            if (forget) await this.service.forgetProviderKey(id);
            else await this.service.saveProviderKey(id, this.key.value, { provider: this.provider.value, endpoint: this.endpoint.value });
            this.key.value = '';
            this.connectionStatus.textContent = forget ? 'Saved API key removed.' : 'API key saved with Windows encryption.';
        } catch (error) {
            this.connectionStatus.textContent = error.message;
        } finally {
            this.keyStoreBusy = false;
            this.setPending(false);
        }
    }

    clearActivity() {
        this.liveTools.clear();
        this.status.textContent = '';
        this.activity.hidden = true;
        showEvidence(this.modelEvidence);
    }

    updateRoots() {
        const previous = this.root.value;
        const roots = this.localRoots();
        this.root.replaceChildren(...roots.map(({ resource }) =>
            new Option(resource.path.toString(), resource.toString())));
        if (roots.some(({ resource }) => resource.toString() === previous)) this.root.value = previous;
        if (roots.length === 0) this.root.add(new Option('Open a local folder first', ''));
    }

    setMode(mode) {
        if (this.mode !== mode) {
            if (this.mode) {
                this.modePrompts[this.mode] = this.prompt.value;
                this.modeTargets[this.mode] = this.target.value;
            }
            this.prompt.value = this.modePrompts[mode];
            this.target.value = (mode === 'ask' ? this.chatState?.targetId : this.modeTargets[mode]) || this.existing.target();
            this.status.textContent = '';
            this.activity.hidden = true;
            showEvidence(this.modelEvidence);
        }
        this.mode = mode;
        this.project.hidden = mode === 'edit';
        this.nameField.hidden = this.rootField.hidden = mode !== 'draft';
        this.attachment.hidden = mode !== 'ask';
        this.existingFiles.node.hidden = mode !== 'edit';
        this.exchanges.hidden = mode !== 'ask';
        this.newChat.hidden = this.historyButton.hidden = mode !== 'ask';
        this.modeLabel.hidden = mode === 'ask';
        this.modeLabel.textContent = modeLabels[mode];
        this.sendButton.textContent = sendLabels[mode];
        this.refreshContext();
        this.clearLookup();
        this.modeButtons.forEach((control, index) => control.setAttribute('aria-pressed', String(['ask', 'draft', 'edit'][index] === mode)));
        this.prompt.placeholder = {
            ask: 'Ask about your addon…',
            draft: 'Describe the addon, its UI, and what each control should do…',
            edit: 'Describe what should change in the UI or Lua…',
        }[mode];
        this.updateChatControls();
        if (mode === 'edit') this.existingFiles.reload();
    }

    clearLookup() {
        this.lookupRevision = (this.lookupRevision ?? 0) + 1;
        const target = targets.find(item => item.id === (this.mode === 'edit' ? this.existing.target() : this.target.value));
        this.apiTarget.textContent = target ? 'Task target · ' + target.label + ' ' + target.build : '';
        this.lookupStatus.textContent = '';
        showEvidence(this.lookupResult);
    }

    async lookupApi() {
        this.clearLookup();
        const revision = ++this.lookupRevision;
        const targetId = this.mode === 'edit' ? this.existing.target() : this.target.value;
        showEvidence(this.lookupResult);
        this.lookupStatus.textContent = 'Looking up the pinned client build…';
        try {
            const result = await this.service.lookupApi({ targetId, query: this.apiQuery.value });
            if (revision !== this.lookupRevision) return;
            this.lookupStatus.textContent = '';
            showEvidence(this.lookupResult, result);
            this.lookupResult.open = true;
        } catch (error) {
            if (revision === this.lookupRevision) this.lookupStatus.textContent = error.message || 'The API lookup failed.';
        }
    }

    clearConnection() {
        this.key.value = '';
        this.controls.profile.value = '';
        this.attach.checked = false;
        this.clearActivity();
        this.connectionStatus.textContent = 'Disconnected. Select a saved provider to reconnect.';
        this.setPending(false);
    }

    setPending(pending) {
        this.pending = pending;
        this.stop.hidden = !pending;
        this.stop.disabled = false;
        this.sendButton.hidden = pending;
        this.controls.node.disabled = pending;
        for (const editor of this.settingEditors) editor.node.inert = pending || this.keyStoreBusy;
        for (const control of [this.test, this.sendButton, this.endpoint, this.model, this.key, this.reset, this.controls.profile,
            this.name, this.target, this.root, this.attach, this.apiQuery, this.lookupButton, this.provider,
            this.streaming.control, this.existingFiles.node, ...this.modeButtons]) {
            control.disabled = pending || this.keyStoreBusy;
        }
        this.updateProviderKeyActions();
        this.updateChatControls();
    }

    stopRequest() {
        this.cancelled = true;
        this.stop.disabled = true;
        this.requestStatus.textContent = 'Stopping request…';
        if (this.requestId) this.service.cancel(this.requestId).catch(() => {});
    }

    acceptProgress(update) {
        if (!this.requestId || update?.requestId !== this.requestId || this.cancelled) return;
        if (update.kind === 'text' && typeof update.delta === 'string') {
            this.chat.append(update.delta);
        } else if (update.kind === 'tool' && Number.isInteger(update.index) && update.index >= 0 && update.index < 8 &&
            typeof update.label === 'string' && ['running', 'completed', 'failed'].includes(update.state)) {
            const scroll = this.transcript;
            const follow = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 42;
            this.liveTools.update(update);
            if (follow) scroll.scrollTop = scroll.scrollHeight;
        }
    }

    async send(kind) {
        if (this.pending || this.keyStoreBusy || this.historyOpen || (kind === 'ask' && (!this.chatState || this.loadingChat))) return;
        const prompt = this.prompt.value;
        const status = kind === 'test' ? this.connectionStatus : this.status;
        if (!this.model.value.trim()) {
            this.connectionStatus.textContent = 'Enter a model ID to connect.';
            if (kind !== 'test') await this.openSettings('connection');
            return;
        }
        if (kind !== 'test' && !prompt.trim()) {
            this.status.textContent = 'Enter a prompt before asking.';
            return;
        }
        const include = kind === 'ask' && this.attach.checked;
        const source = include ? this.selectedSource() : undefined;
        if (include && !source) {
            this.status.textContent = 'Select a widget in Live View before attaching its source.';
            return;
        }
        const name = this.name.value.trim();
        const targetId = this.target.value;
        const root = this.root.value;
        if (kind === 'draft') {
            try {
                draftOptions(name, targetId);
                if (!root) throw new Error('Open a local workspace folder for the proposal.');
            } catch (error) {
                this.status.textContent = error.message;
                return;
            }
        }
        const selected = kind === 'edit' ? this.existingFiles.selected : [];
        if (kind === 'edit' && (!selected.length || selected.length > maxEditFiles)) {
            this.status.textContent = 'Check between 1 and ' + maxEditFiles + ' addon files to share.';
            return;
        }
        const generation = ++this.generation;
        this.cancelled = false;
        this.requestId = undefined;
        this.requestStatus = status;
        this.setPending(true);
        status.textContent = kind === 'test' ? 'Testing connection…'
            : kind === 'draft' ? 'Generating FrameXML and Lua…'
            : kind === 'edit' ? 'Preparing a file-by-file proposal…' : 'Waiting for the model…';
        try {
            if (kind === 'ask') await this.draftWrite;
            const snapshot = kind === 'edit' ? await this.existing.capture(this.existingFiles.project, selected) : undefined;
            if (generation !== this.generation) return;
            if (this.cancelled) throw new Error('The request was stopped.');
            const workspace = this.scope(kind, snapshot);
            if (workspace !== this.contextScope) {
                this.contextScope = workspace;
                this.controls.refresh(this.settings.entries, workspace, this.mode);
            }
            const context = kind === 'test' ? {} : this.controls.request(workspace);
            const projectSnapshot = context.localToolIds?.some(id => localTools[id].project)
                ? await this.existing.assistantManifest(snapshot?.context.target.id ?? targetId, snapshot?.project) : undefined;
            if (generation !== this.generation) return;
            if (this.cancelled) throw new Error('The request was stopped.');
            if (kind !== 'test') {
                this.liveTools.clear();
                this.activity.hidden = true;
                showEvidence(this.modelEvidence);
            }
            if (kind === 'ask') {
                this.chat.begin(prompt);
                this.prompt.value = this.chatState.draft = '';
            }
            this.requestId = crypto.randomUUID();
            const reply = await this.service.complete({ kind, requestId: this.requestId, provider: this.provider.value, endpoint: this.endpoint.value,
                model: this.model.value, key: this.key.value,
                ...(this.controls.profile.value && { providerProfileId: this.controls.profile.value }),
                ...context,
                ...(projectSnapshot && { projectSnapshot }),
                ...(kind !== 'test' && { apiQuery: this.apiQuery.value }),
                ...(kind === 'ask' && { prompt, source, targetId, chatId: this.chatState.id, chatWorkspace: this.chatWorkspace,
                    stream: this.streaming.control.checked }),
                ...(kind === 'draft' && { prompt, name, targetId }),
                ...(snapshot && { prompt, targetId: snapshot.context.target.id, files: snapshot.context.files }),
            });
            if (generation !== this.generation) return;
            if (this.cancelled) throw new Error('The request was stopped.');
            if (kind === 'test') {
                status.textContent = reply.text;
                return;
            }
            this.liveTools.clear();
            showEvidence(this.modelEvidence, reply.evidence);
            showActivity(this.activity, reply);
            const assistantRun = { context: reply.context, trace: reply.trace };
            if (kind === 'draft') {
                await this.review({ ...validateDraft(name, targetId, decodeDraft(reply.text)), assistantRun }, root);
                this.status.textContent = 'Proposal ready for review.';
            } else if (snapshot) {
                const draft = validateAddonEdits(snapshot.context.target.id, snapshot.context.files, decodeDraft(reply.text));
                const layouts = draft.files.filter(file => file.layout)
                    .map(file => ({ name: file.name, data: file.layout, changed: true }));
                if (!layouts.length) {
                    const current = await this.existing.currentLayout(snapshot);
                    if (current) layouts.push(current);
                }
                if (generation !== this.generation) return;
                if (this.cancelled) throw new Error('The request was stopped.');
                await this.review({ ...draft, snapshot, layouts, name: snapshot.project.name, assistantRun });
                this.status.textContent = 'Edit proposal ready for review.';
            } else {
                this.status.textContent = '';
                this.chat.settle(reply.text);
                this.chatTitle.textContent = this.chatState.title = reply.chatTitle;
                this.chatState.targetId = targetId;
            }
        } catch (error) {
            if (generation === this.generation) {
                this.chat.settle(undefined, true);
                this.liveTools.interrupt();
                status.textContent = error.message || 'The model request failed.';
            }
        } finally {
            if (generation === this.generation) {
                this.requestId = this.requestStatus = undefined;
                this.setPending(false);
                if (this.restoreAfterRequest) {
                    this.restoreAfterRequest = false;
                    this.restoreWorkspaceChat();
                }
            }
        }
    }

    dispose() {
        this.generation++;
        this.lookupRevision++;
        this.key.value = '';
        this.chat.clear();
        if (this.requestId) this.service.cancel(this.requestId).catch(() => {});
        super.dispose();
    }

    onActivateRequest(message) {
        super.onActivateRequest(message);
        this.prompt.focus();
    }
}

module.exports = { LlmWidget, llmWidgetId };
