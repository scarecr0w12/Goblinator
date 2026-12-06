const { ConfirmDialog, SingleTextInputDialog } = require('@theia/core/lib/browser/dialogs');
const { chatTitleError } = require('./llm-protocol');

const actions = {
    pin: { kind: 'pin', iconClass: 'codicon codicon-pin', tooltip: 'Pin chat' },
    unpin: { kind: 'unpin', iconClass: 'codicon codicon-pinned', tooltip: 'Unpin chat' },
    archive: { kind: 'archive', iconClass: 'codicon codicon-archive', tooltip: 'Archive chat' },
    restore: { kind: 'restore', iconClass: 'codicon codicon-unarchive', tooltip: 'Restore chat' },
    rename: { kind: 'rename', iconClass: 'codicon codicon-edit', tooltip: 'Rename chat' },
    delete: { kind: 'delete', iconClass: 'codicon codicon-trash', tooltip: 'Delete chat' },
};

class DeleteChatDialog extends ConfirmDialog {
    onActivateRequest() {
        this.closeButton.focus();
    }
}

function pickChat(quickInput, chats, active, archived, filter) {
    const picker = quickInput.createQuickPick();
    picker.title = archived ? 'Archived chats' : 'Chat history';
    picker.placeholder = archived ? 'Search archived chats' : 'Search chat history';
    if (archived) picker.description = chats.length ? 'Select a chat to restore and open it.' : 'No archived chats.';
    picker.matchOnDetail = true;
    picker.matchOnDescription = true;
    picker.value = filter;
    picker.buttons = [archived
        ? { iconClass: 'codicon codicon-arrow-left', tooltip: 'Show active chats' }
        : { iconClass: 'codicon codicon-archive', tooltip: 'Show archived chats' }];
    picker.items = chats.map(chat => ({
        id: chat.id,
        label: chat.title,
        description: (!archived && chat.pinned ? 'Pinned · ' : '') +
            (chat.id === active ? 'Current · ' : '') + new Date(chat.updatedAt).toLocaleString(),
        detail: chat.draft ? 'Draft · ' + chat.draft.trim().replace(/\s+/gu, ' ') : undefined,
        buttons: archived
            ? [actions.restore, actions.rename, actions.delete]
            : [chat.pinned ? actions.unpin : actions.pin, actions.archive, actions.rename, actions.delete],
    }));
    return new Promise(resolve => {
        let choice;
        function finish(result) {
            choice = { ...result, filter: picker.value };
            picker.hide();
        }
        picker.onDidAccept(() => {
            const [selected] = picker.selectedItems;
            if (selected) finish({ selected });
        });
        picker.onDidTriggerButton(() => finish({ action: { kind: 'toggle-view' } }));
        picker.onDidTriggerItemButton(({ button, item }) => finish({ action: { kind: button.kind, item } }));
        picker.onDidHide(() => {
            picker.dispose();
            resolve(choice ?? {});
        });
        picker.show();
    });
}

function openDialog(dialog, title) {
    dialog.node.setAttribute('role', 'dialog');
    dialog.node.setAttribute('aria-modal', 'true');
    dialog.node.setAttribute('aria-label', title);
    return dialog.open();
}

function promptChatTitle(title) {
    const dialog = new SingleTextInputDialog({
        title: 'Rename chat',
        initialValue: title,
        confirmButtonLabel: 'Rename',
        validate: chatTitleError,
    });
    dialog.inputField.setAttribute('aria-label', 'Chat title');
    return openDialog(dialog, 'Rename chat');
}

function confirmDeleteChat(title) {
    const message = document.createElement('p');
    message.id = 'studio-delete-chat-description';
    message.textContent = 'Delete “' + title + '” and its messages and draft from this workspace?';
    const dialog = new DeleteChatDialog({
        title: 'Delete chat?',
        msg: message,
        ok: 'Delete',
        maxWidth: 500,
        wordWrap: 'anywhere',
    });
    dialog.node.setAttribute('aria-describedby', message.id);
    return openDialog(dialog, 'Delete chat?');
}

module.exports = { pickChat, promptChatTitle, confirmDeleteChat };
