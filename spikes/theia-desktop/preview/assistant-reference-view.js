const { node, button, field, input } = require('./llm-elements');
const { select } = require('./assistant-settings');
const { targets } = require('./toc');
const { evidencePanel, showEvidence } = require('./api-evidence');
const { localTools } = require('./assistant-tool-catalog');

function sourceLink(url, label) {
    const link = node('a', '', label);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
}

function section(title, description) {
    const content = node('section', 'studio-reference-section');
    content.append(node('h2', '', title));
    if (description) content.append(node('p', '', description));
    return content;
}

function action(status, execute) {
    return async () => {
        if (status.getAttribute('aria-busy') === 'true') return;
        status.setAttribute('aria-busy', 'true');
        status.textContent = 'Working…';
        try { status.textContent = (await execute()) ?? ''; }
        catch (error) { status.textContent = error.message || 'The reference could not be loaded.'; }
        finally { status.removeAttribute('aria-busy'); }
    };
}

function statusLine() {
    const status = node('p', 'studio-reference-status');
    status.setAttribute('role', 'status');
    return status;
}

function referenceBrowser(service, lookup, query, getTarget) {
    const panel = node('div', 'studio-reference-page');
    const search = section('API lookup');
    search.append(lookup);

    const comparison = section('Compare API contracts', 'Enter an exact symbol in API lookup, then select a second build.');
    const target = select(Object.fromEntries(targets.map(value => [value.id, value.label])), 'Comparison target');
    target.value = 'mists';
    const status = statusLine();
    const results = ['Selected build', 'Comparison build'].map(evidencePanel);
    const compare = action(status, async () => {
        results.forEach(result => showEvidence(result));
        const result = await service.compareWowApi({ targetId: getTarget(), otherTargetId: target.value, query: query.value.trim() });
        [result.from, result.to].forEach((item, index) => {
            showEvidence(results[index], item);
            results[index].lastElementChild.append(sourceLink(item.sourceUrl, 'Pinned build source'));
            results[index].open = true;
        });
        return { unverified: 'The bundled evidence cannot establish a comparison for this symbol.',
            'same-declared-contract': 'The two builds declare the same contract for this symbol.',
            'different-declared-contract': 'The two builds declare different contracts for this symbol.' }[result.comparison];
    });
    comparison.append(field('Comparison target', target), button('Compare exact symbol', compare), status, ...results);

    const guides = section('Development guides', 'Search workflows for addon development, UI, client compatibility, or tool configuration.');
    const term = input('search', 'Try SavedVariables or controller', 120);
    term.setAttribute('aria-label', 'Search development guides');
    const searchStatus = statusLine();
    const matches = node('div', 'studio-guide-results');
    const find = action(searchStatus, async () => {
        matches.replaceChildren();
        const reply = await service.searchWowGuides(term.value.trim());
        for (const item of reply.guides) {
            const details = node('details');
            details.append(node('summary', '', item.name), node('pre', 'studio-library-instructions', item.instructions),
                ...item.links.map(url => sourceLink(url, new URL(url).hostname + new URL(url).pathname)));
            matches.append(details);
        }
        return reply.guides.length ? `${reply.guides.length} guides found.` : 'No guides match this query.';
    });
    const form = node('form', 'studio-llm-actions');
    const submit = node('button', 'studio-author-button', 'Search guides');
    submit.type = 'submit';
    form.onsubmit = event => { event.preventDefault(); find(); };
    form.append(term, submit);
    guides.append(form, searchStatus, matches);

    const builds = section('Bundled build coverage');
    const profileStatus = statusLine();
    const list = node('ul', 'studio-reference-profiles');
    builds.append(profileStatus, list);
    action(profileStatus, async () => {
        const profiles = await service.listWowProfiles();
        for (const profile of profiles) {
            const row = node('li');
            row.append(node('strong', '', `${profile.label} ${profile.build}`),
                node('span', '', `Interface ${profile.interface} · ${profile.exactCatalog ? `${profile.declarationCount.toLocaleString()} offline declarations` : 'Pinned source available'}`),
                sourceLink(profile.uiSource, 'Browse pinned UI source'));
            list.append(row);
        }
    })();
    panel.append(search, comparison, guides, builds);
    return panel;
}

function toolsPage(serverSettings) {
    const panel = node('div', 'studio-reference-page');
    const catalog = section('Built-in tools', 'Select tools for a request under Task. Reference tools run offline. Project tools work on the manifest and source you share.');
    const list = node('dl', 'studio-built-in-tools');
    for (const [id, tool] of Object.entries(localTools)) {
        const entry = node('div');
        entry.append(node('dt', '', tool.label), node('dd', '', tool.description), node('code', '', id));
        list.append(entry);
    }
    catalog.append(list);
    const bundled = section('Goblinator WoW Reference MCP', 'A bundled stdio server for using the offline reference tools from an MCP client. From the desktop source folder, run the command below as the client’s server command.');
    bundled.append(node('code', '', 'node preview/wow-mcp-server.cjs'),
        sourceLink('https://modelcontextprotocol.io/specification/2025-11-25/server/tools', 'MCP tool specification'));
    const external = section('External MCP servers', 'Save a server, inspect its tools, and approve the ones you want to allow. Authorize the server for each request under Task.');
    external.append(serverSettings);
    panel.append(catalog, bundled, external);
    return panel;
}

module.exports = { referenceBrowser, toolsPage };
