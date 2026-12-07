const { BaseWidget } = require('@theia/core/lib/browser/widgets/widget');
const { button, node } = require('./llm-elements');
require('./assistant-settings-view.css');

const assistantSettingsId = 'addon-studio.assistant-settings';
const labels = { connection: 'Connection', task: 'Task', library: 'Guidance', tools: 'Tools & MCP', api: 'WoW Reference' };

class AssistantSettingsView extends BaseWidget {
    constructor(content) {
        super();
        this.id = assistantSettingsId;
        this.title.label = 'Assistant Settings';
        this.title.iconClass = 'codicon codicon-settings-gear';
        this.title.closable = true;
        this.node.classList.add('studio-assistant-settings-view');

        const page = node('div', 'studio-assistant-settings-content');
        this.heading = node('h1', '', 'Assistant Settings');
        this.heading.tabIndex = -1;
        const navigation = node('nav', 'studio-assistant-settings-navigation');
        navigation.setAttribute('aria-label', 'Assistant settings sections');
        this.sections = Object.entries(labels).map(([id, label]) => {
            const section = node('section', 'studio-assistant-settings-section');
            section.id = assistantSettingsId + '-' + id;
            section.dataset.settingsSection = id;
            section.setAttribute('aria-label', label);
            section.append(content[id]);
            const tab = button(label, () => this.showSection(id));
            tab.setAttribute('aria-controls', section.id);
            navigation.append(tab);
            return { id, section, tab };
        });
        page.append(this.heading, navigation, ...this.sections.map(item => item.section));
        this.node.append(page);
        this.showSection('connection');
    }

    showSection(id) {
        for (const item of this.sections) {
            item.section.hidden = item.id !== id;
            item.tab.setAttribute('aria-pressed', String(item.id === id));
        }
    }

    onActivateRequest(message) {
        super.onActivateRequest(message);
        this.heading.focus({ preventScroll: true });
    }
}

module.exports = { AssistantSettingsView, assistantSettingsId };
