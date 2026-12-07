# WoW assistant sources, coverage, and implementation

## What the earlier research led to

The earlier ecosystem review proposed client-bound reference data, tools tied to a user-selected project snapshot, and reusable development guidance. Goblinator 0.2.0 shipped three agent choices, user-created settings, two exact-build API catalogs, and one built-in lookup tool. Goblinator 0.3.0 adds the guidance, coverage, and tools below to the existing chat and proposal workflow. [Earlier ecosystem review](wow-llm-ecosystem-research.md) · [0.2.0 source snapshot](https://github.com/scarecr0w12/Goblinator/tree/v0.2.0)

| Research finding | Goblinator implementation |
| --- | --- |
| Agents, rules, skills, and prompt templates serve different purposes. | Guidance has four searchable categories. Agents select a specialization, enabled rules apply automatically in scope, selected skills contribute task-specific instructions, and a prompt template inserts editable text. Built-ins are readable and can be copied into editable custom entries. |
| Skills should load detailed guidance on demand. | Eleven bundled workflows can be browsed or searched offline. A request receives at most four selected workflows and up to 32,000 characters of total guidance. Markdown import captures the open document's text for review. Attached folders and scripts in the Agent Skills specification are outside that import flow. |
| Source declarations need a client build and provenance. | All five supported target profiles have an exact-build, offline catalog. The Reference page shows source commits, declaration counts, line links, and exact-symbol comparisons. |
| Tools should use structured inputs, scoped evidence, and visible execution. | Local tools have validated inputs and bounded output. Project calls use a manifest and, in Edit mode, the already selected buffer snapshots. The provider supplies tool arguments from the approved list. Request activity shows the tools and whether each call completed. |
| MCP discovery and use require clear consent. | Tools & MCP shows Goblinator's offline tools and manages external servers separately. The user inspects a saved external server, chooses its allowed tool names, and opts in for a single request. Built-in reference functions are also available through a real stdio MCP server. |

The customization design distinguishes persistent rules from task workflows and short reusable prompts. The MCP flow follows the specification's input schemas, tool discovery, and visible invocation model. [VS Code customization overview](https://code.visualstudio.com/docs/agent-customization/overview) · [Agent Skills specification](https://agentskills.io/specification) · [MCP tool specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) · [MCP transports](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

## API evidence hierarchy

1. **Selected build and load order.** Determine the exact client profile and the actual manifest before choosing APIs. A TOC alone establishes declared files and constraints. It takes source inspection to establish which addons, XML includes, templates, and modules provide a particular contract. [WoW UI source mirror](https://github.com/Gethe/wow-ui-source) · [Forever FrameXML schema at its pinned commit](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_SharedXML/UI.xsd)
2. **Generated API contract.** Use the declaration to establish signatures, event payloads, types, nilability, and restrictions. Treat absent symbols as unresolved. A declaration can belong to internal, shared, or front-end code. Addon access, runtime order, and Secret Values handling require additional evidence. [WoWAddonAPIAgents generated reference approach](https://github.com/JBurlison/WoWAddonAPIAgents#api-freshness)
3. **Handwritten UI and behavior.** Read pinned XML and Lua for native templates, ownership, loading and callback behavior. In a Settings feature, identify the Settings registration path separately from the addon’s SavedVariables ownership, migration and localization. For protected controls, inspect the owner and allowed transitions before changing handlers. [Pinned Forever Settings addon](https://github.com/Gethe/wow-ui-source/tree/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_Settings)
4. **Verification.** Parse the relevant sources, check manifest and dependencies, and exercise synthetic scenarios in Live View where supported. For unsupported client behavior, record a user-performed verification step. A Lua/FrameXML interpreter gives different evidence from a real client. [Wowless project](https://github.com/wowless/wowless)
5. **Packaging.** Inspect edition-specific TOCs and artifact contents at the release revision. Review `.pkgmeta` rules, embedded libraries, dependencies, license notices, and localized strings. Goblinator's package tool builds an inventory plan. Run actual packaging and publication through the addon repository's own workflow. [BigWigs Packager](https://github.com/BigWigsMods/packager#the-packagemeta-file)

| Profile | Build | Interface | Offline declarations |
| --- | --- | ---: | ---: |
| WoW Forever | `1.60.1.71139` | 16001 | 10,260 |
| Retail | `12.1.7.71238` | 120107 | 10,341 |
| Mists Classic | `5.5.4.71089` | 50504 | 7,435 |
| Classic Era | `1.15.9.70576` | 11509 | 7,436 |
| Burning Crusade Anniversary | `2.5.6.70577` | 20506 | 7,436 |

For example, compare `UnitHealth` on Forever and Classic Era. The Forever source records restrictions that are absent from the selected Era declaration. The comparison tool reports a difference in declared contracts and the source lines for both. Runtime access remains a separate question. [Forever declaration](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitDocumentation.lua#L1525) · [Era declaration](https://github.com/Gethe/wow-ui-source/blob/4192ac60067fc55566182291bc67c85dd9b6794d/Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitDocumentation.lua#L877)

## What ships

**Guidance** includes six agents, three baseline rules, eleven skills, and six prompt templates. Skills cover target compatibility, addon lifecycle, FrameXML and native UI, keyboard and controller use, settings and persistence, restricted data, gameplay contracts, debugging, packaging, MCP, and assistant skill authoring. Source links remain available in the guidance browser and offline search. Saved connection profiles and external servers keep their existing IDs and data when upgrading.

| Tool | What it returns |
| --- | --- |
| `wow_target_profiles` | Build, Interface, declaration count, and pinned UI source for each profile. |
| `wow_api_lookup` | Exact declarations or bounded namespace matches for the selected build. |
| `wow_api_compare` | Exact symbol results for two profiles, with sameness, contract differences, and unresolved evidence. |
| `wow_ui_lookup` | Relevant UI workflows plus the selected build’s FrameXML schema and source links. Template inheritance is still a source review task. |
| `wow_reference_search` | Ranked, bounded matches from bundled development guides and their sources. |
| `project_inspect` | Shared TOC name, target, Interface, file order, dependencies, SavedVariables, and snapshot digest. |
| `project_read_files` | Line-numbered excerpts from selected Lua and XML buffers within the same snapshot. |
| `addon_validate` | Manifest, Lua syntax, and FrameXML root or namespace diagnostics, plus unresolved API references. This is a static check of shared sources. |
| `addon_preview` | Startup widget and log summary from the bounded simulator for a fully selected, self-contained addon. For include trees, companion addons, screenshots, and interactive review use Live View. |
| `addon_package_preview` | Planned archive name and ordered TOC inventory, with inferred gaps and checks still needed. |

Reference tools use bundled offline data. Project tools are available in Ask or Edit when relevant. Source excerpts and simulated startup require Edit's selected files. Project tools and an external MCP server are authorized on separate requests. Provider and MCP credentials remain session-scoped. The assistant's existing review flow handles proposed changes. [MCP security practices](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices)

### Connect the bundled MCP server

From a desktop checkout with `npm ci` complete, configure an MCP client to run `node` with the absolute path to `spikes/theia-desktop/preview/wow-mcp-server.cjs` as its only argument. For example:

```json
{
  "mcpServers": {
    "goblinator-wow-reference": {
      "command": "C:/path/to/node.exe",
      "args": ["E:/path/to/Goblinator/spikes/theia-desktop/preview/wow-mcp-server.cjs"]
    }
  }
}
```

The server runs over standard input and output, and provides the five `wow_*` tools. Use an explicit `targetId` of `forever`, `retail`, `mists`, `era`, or `anniversary` for build-bound calls. Desktop project tools use Goblinator's own request snapshots. The independent server needs no token or game installation. Save manually configured servers in **Tools & MCP** for requests in Goblinator itself. [MCP stdio transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#stdio)

For the Windows package, configure the client to launch `Goblinator.exe` in Electron's Node mode. Replace both example paths with the absolute paths for your installation. The server uses the packaged runtime and offline catalogs.

```json
{
  "mcpServers": {
    "goblinator-wow-reference": {
      "command": "C:/Users/YourName/AppData/Local/Programs/Goblinator/Goblinator.exe",
      "args": ["C:/Users/YourName/AppData/Local/Programs/Goblinator/resources/app.asar/preview/wow-mcp-server.cjs"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

List tools to confirm the connection, then call `wow_target_profiles` with `{}` to see the supported target IDs. For example, call `wow_api_lookup` with `{ "targetId": "forever", "query": "ADDON_LOADED" }` to retrieve the event declaration and pinned source link. [Tools and MCP walkthrough](https://github.com/scarecr0w12/Goblinator/wiki/Tools-and-MCP)

## Reproduce the offline catalogs

Forever and Mists Classic use the WoWAddonAPIAgents package importer and included notice. Retail, Classic Era and Burning Crusade Anniversary use the direct source importer, which checks the pinned source build, filename inventory, and Git blob ID of every parsed source. The upstream extractor modules are pinned and checked by SHA-256 before importing. The extractor reads the WoW Lua source as data. [Package importer](../spikes/theia-desktop/scripts/import-wow-api.cjs) · [Source importer](../spikes/theia-desktop/scripts/import-wow-ui-source.mjs) · [Upstream extractor revision](https://github.com/JBurlison/WoWAddonAPIAgents/tree/eba4314139f55bc08ec2dbbaaff353122027bfa5/scripts)

Get `version.txt` and `Interface/AddOns/Blizzard_APIDocumentationGenerated` from the exact target commit in `preview/toc.js`. Obtain its recursive tree response from the GitHub Git Trees API. From the pinned extractor revision, copy `reference-data.mjs`, `audit-api-coverage.mjs`, and `lib.mjs` into one local directory. Run the importer from `spikes/theia-desktop`:

```powershell
node scripts/import-wow-ui-source.mjs retail 'path/to/extracted/source' 'path/to/tree.json' 'path/to/extractor'
```

Use `era` or `anniversary` for the corresponding build. Review source changes before moving a pin. A successful import establishes exact source coverage for generated declarations. In-game operation, handwritten UI coverage, hosted model compatibility, and later patches require separate verification.
