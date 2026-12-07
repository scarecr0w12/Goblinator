const localTools = {
    wow_target_profiles: { label: 'WoW target profiles', description: 'List Goblinator client profiles, exact-build catalog coverage, and pinned source links.' },
    wow_api_lookup: { label: 'WoW API lookup', description: 'Look up a symbol or namespace on the selected project build with signatures and source links.' },
    wow_api_compare: { label: 'WoW API comparison', description: 'Compare an exact API symbol with a second client build and report where evidence is unavailable.' },
    wow_ui_lookup: { label: 'WoW UI references', description: 'Find source and schema starting points for native controls, Settings, FrameXML, and focus.' },
    wow_reference_search: { label: 'WoW development guides', description: 'Search bundled workflows with their primary source links.' },
    project_inspect: { label: 'Inspect addon manifest', description: 'Read the shared manifest summary, target, dependencies, and order.', project: true },
    project_read_files: { label: 'Read selected sources', description: 'Read a bounded line range from a Lua or XML file already selected for editing.', project: true, files: true },
    addon_validate: { label: 'Validate addon snapshot', description: 'Check the shared manifest and selected Lua or XML files for static diagnostics.', project: true },
    addon_preview: { label: 'Simulate addon startup', description: 'Run the complete selected self-contained addon in Goblinator’s offline simulator.', project: true, files: true },
    addon_package_preview: { label: 'Plan addon package', description: 'Summarize the shared manifest’s archive paths and packaging gaps.', project: true },
};

function requestedTools(request) {
    const ids = request.localToolIds ?? [];
    if (!Array.isArray(ids) || ids.length > Object.keys(localTools).length ||
        ids.some(id => typeof id !== 'string' || !Object.hasOwn(localTools, id))) throw new Error('Choose supported built-in tools for this request.');
    return [...new Set([...ids, ...(request.apiTools === true ? ['wow_api_lookup'] : [])])];
}

module.exports = { localTools, requestedTools };
