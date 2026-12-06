const { node } = require('./llm-elements');
require('./api-evidence.css');

function evidencePanel(title) {
    const details = node('details', 'studio-api-evidence');
    details.hidden = true;
    details.append(node('summary', '', title), node('div'));
    return details;
}

function showEvidence(panel, evidence) {
    const [heading, body] = panel.children;
    body.replaceChildren();
    panel.hidden = !evidence;
    if (!evidence) {
        panel.open = false;
        return;
    }
    const label = heading.dataset.label ??= heading.textContent;
    heading.textContent = label + ' · ' + evidence.label + ' ' + evidence.build;
    if (!evidence.commit) {
        body.append(node('p', '', 'No API catalog for this exact build. API availability remains unverified.'));
        return;
    }
    body.append(node('p', '', 'Interface ' + evidence.interface + ' · source ' + evidence.commit.slice(0, 12) +
        '. Source declarations only. Addon access and live behavior remain unverified.'));
    if (evidence.records.length) {
        const list = node('ul');
        for (const record of evidence.records) {
            const entry = node('li');
            const source = node('a', '', 'View source');
            source.href = record.sourceUrl;
            source.target = '_blank';
            source.rel = 'noopener noreferrer';
            source.setAttribute('aria-label', 'View source for ' + record.symbol);
            entry.append(node('code', '', record.signature), source);
            if (record.usage) entry.append(node('span', '', record.usage.path + ':' + record.usage.line));
            if (record.annotations) entry.append(node('span', '', record.annotations));
            list.append(entry);
        }
        body.append(list);
    }
    if (evidence.unresolved.length) {
        body.append(node('p', '', 'No declaration found for ' + evidence.unresolved.join(', ') + '. Availability remains unverified.'));
    } else if (!evidence.records.length) {
        body.append(node('p', '', 'No API declarations matched.'));
    }
    if (evidence.limited) body.append(node('p', '', 'Showing a limited set of declarations.'));
}

module.exports = { evidencePanel, showEvidence };
