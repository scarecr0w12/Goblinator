const { node } = require('./llm-elements');
const { renderChatMarkdown } = require('./chat-markdown');

class ChatTranscript {
    constructor(scrollArea, exchanges) {
        this.scrollArea = scrollArea;
        this.exchanges = exchanges;
    }

    turn(prompt, latest) {
        const pair = node('article', 'studio-chat-turn');
        const question = node('pre', 'studio-chat-question', prompt);
        const response = node('div', 'studio-chat-markdown' + (latest ? ' studio-llm-response' : ''));
        question.setAttribute('aria-label', 'Your message');
        response.setAttribute('aria-label', 'Assistant response');
        pair.append(question, response);
        return { pair, response };
    }

    savedTurn(entry, latest) {
        const { pair, response } = this.turn(entry.prompt, latest);
        response.innerHTML = renderChatMarkdown(entry.reply);
        response.hidden = !entry.reply;
        if (!entry.complete) this.interrupted(pair);
        return pair;
    }

    interrupted(pair) {
        pair.append(node('span', 'studio-chat-interrupted', 'Interrupted'));
    }

    restore(turns) {
        this.clear();
        this.exchanges.append(...turns.map((entry, index) => this.savedTurn(entry, index === turns.length - 1)));
        this.scrollArea.scrollTop = this.scrollArea.scrollHeight;
    }

    prepend(turns) {
        const scroll = this.scrollArea;
        const offset = scroll.scrollHeight - scroll.scrollTop;
        this.exchanges.prepend(...turns.map(entry => this.savedTurn(entry, false)));
        scroll.scrollTop = scroll.scrollHeight - offset;
    }

    begin(prompt) {
        this.exchanges.querySelector('.studio-llm-response')?.classList.remove('studio-llm-response');
        const { pair, response } = this.turn(prompt, true);
        response.setAttribute('aria-busy', 'true');
        response.setAttribute('aria-live', 'off');
        response.hidden = true;
        this.exchanges.append(pair);
        this.pending = { pair, response, text: '' };
        this.scrollArea.scrollTop = this.scrollArea.scrollHeight;
    }

    append(delta) {
        if (!this.pending) return;
        this.pending.text += delta;
        if (!this.timer) this.timer = setTimeout(() => {
            this.timer = undefined;
            this.render();
        }, 45);
    }

    render() {
        if (!this.pending) return;
        const { response, text } = this.pending;
        const scroll = this.scrollArea;
        const follow = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 42;
        response.innerHTML = renderChatMarkdown(text);
        response.hidden = !text;
        if (follow) scroll.scrollTop = scroll.scrollHeight;
    }

    settle(text, interrupted = false) {
        clearTimeout(this.timer);
        this.timer = undefined;
        if (!this.pending) return;
        const { pair, response } = this.pending;
        if (typeof text === 'string') this.pending.text = text;
        response.setAttribute('aria-live', 'polite');
        this.render();
        response.removeAttribute('aria-busy');
        if (interrupted) this.interrupted(pair);
        this.pending = undefined;
    }

    clear() {
        clearTimeout(this.timer);
        this.timer = this.pending = undefined;
        this.exchanges.replaceChildren();
    }
}

class LiveToolActivity {
    constructor() {
        this.node = node('section', 'studio-live-tools');
        this.node.setAttribute('aria-label', 'Live tool activity');
        this.rows = new Map();
        this.list = node('ul');
        this.node.append(this.list);
        this.node.hidden = true;
    }

    update({ index, label, state }) {
        if (!this.rows.has(index)) {
            const row = node('li');
            const status = node('span', 'studio-live-tool-state');
            status.setAttribute('role', 'status');
            row.append(node('span', 'studio-live-tool-label', label), status);
            this.list.append(row);
            this.rows.set(index, status);
        }
        const status = this.rows.get(index);
        status.dataset.toolState = state;
        status.textContent = { running: 'Running', completed: 'Completed', failed: 'Failed' }[state];
        this.node.hidden = false;
    }

    interrupt() {
        for (const status of this.rows.values()) {
            if (status.dataset.toolState === 'running') {
                status.dataset.toolState = 'interrupted';
                status.textContent = 'Interrupted';
            }
        }
    }

    clear() {
        this.rows.clear();
        this.list.replaceChildren();
        this.node.hidden = true;
    }
}

module.exports = { ChatTranscript, LiveToolActivity };
