class WidgetOutline {
    constructor(select, selectParent) {
        this.node = document.createElement('details');
        this.node.className = 'studio-outline';
        const summary = document.createElement('summary');
        summary.textContent = 'Widget outline';
        this.parent = document.createElement('button');
        this.parent.type = 'button';
        this.parent.className = 'studio-author-button';
        this.parent.textContent = 'Select parent';
        this.parent.disabled = true;
        this.parent.onclick = selectParent;
        this.list = document.createElement('ul');
        this.list.className = 'studio-outline-list';
        this.node.append(summary, this.parent, this.list);
        this.select = select;
        this.items = new Map();
    }

    render(frames) {
        this.items.clear();
        const item = frame => {
            const li = document.createElement('li');
            const control = document.createElement('button');
            control.type = 'button';
            control.className = 'studio-outline-item';
            control.dataset.outlineId = frame.id;
            control.textContent = frame.displayName;
            control.title = frame.type + ' · ' + frame.name;
            control.onclick = () => this.select(frame.id);
            this.items.set(frame.id, control);
            li.append(control);
            if (frame.children.length) {
                const nested = document.createElement('ul');
                nested.append(...frame.children.map(item));
                li.append(nested);
            }
            return li;
        };
        this.list.replaceChildren(...frames.map(item));
    }

    highlight(frame, hasParent) {
        this.items.get(this.selected)?.removeAttribute('aria-current');
        this.selected = frame?.id;
        this.items.get(this.selected)?.setAttribute('aria-current', 'true');
        this.parent.disabled = !hasParent;
    }
}

module.exports = { WidgetOutline };
