# Goblinator development

The desktop app lives in [`spikes/theia-desktop`](../spikes/theia-desktop/README.md). Run it from source or build the Windows package with the [build guide](build-and-release.md). The source and smoke fixture cover the desktop workbench in a self-contained workspace.

| Component | Responsibility |
| --- | --- |
| Theia extension frontend | Registers commands, workbench panels, Monaco completions, and the FrameXML designer. |
| Theia extension backend | Hosts RPC services for local settings and chat, model requests, tool calls, snippets, approved addon creation, and Lua preview. |
| Lua preview worker | Runs the bounded Fengari environment and returns simulated widget state and diagnostics. |
| Offline API catalog | Indexes declarations by exact build and exposes references to lookup, prompts, proposal review, and preview. |
| `tests/` and `smoke.cjs` | Exercise source-level behavior and full desktop workflows against a temporary workspace and local fixtures. |

The same Theia configuration directory (`~/.addon-studio-desktop-spike` outside portable or custom profiles) and application data filenames are used after the rename, so stored settings, snippets, and chats can be reopened. Workspace-scoped records stay associated with the original workspace path. Electron-managed window state may start fresh under the Goblinator product name.

## Project startup

The [development roadmap](development-roadmap.md) gives the release order and author acceptance tasks. The source-load resolver carries referring TOC and XML lines into Live View, and the runtime uses function-definition metadata to locate a clicked button’s handler. Editor navigation resolves only sources loaded for that preview session. The desktop smoke test exercises a cross-file handler edit and a Retail-specific missing package external in a disposable checkout.

The Projects tab uses Theia's local workspace service, recent-workspace list, native file dialogs, and workspace reload flow. A normal Electron launch opens an empty workbench so the picker can ask which project to use. Launching with a project path or switching an open workspace supplies a location to Theia and opens it directly. The starter project uses the same validated file creation as approved addon proposals. Live View stores its selected client target by workspace URI in the desktop profile.

The standalone Theia app implements the first designer workflow. Open an addon directory, inspect its selected manifest and client target, and edit an anchored frame from Live View. The workbench draws nested FrameXML widgets and writes drag and keyboard moves to the current XML buffer through Monaco’s normal undo stack.

## Verify the first workflow

1. Open the sample addon in the Windows app. Its default manifest targets Forever, and its Mainline manifest targets Retail. Switch the target in the project panel and inspect the selected manifest, declared interface, and load order.
2. Open the sample XML. Select the outer frame or its nested Details button. Drag a frame in either canvas mode, then Undo in the source editor. The editor shows the changed anchor offsets and a dirty document until the edit is saved or undone.
3. Use the code editor and the preview side by side. The preview retains the boxed iron-and-brass skin while the designer reads position and size from source.

The initial designer supports positive literal sizes, top-level frames and widgets in nested `Frames` sections. Pointer movement and keyboard nudges support one explicit literal anchor to the canvas or enclosing frame. Template inheritance, relative dimensions, external anchors, and multiple anchors require additional layout work. Those anchors remain available for source editing. The project panel reports declared interfaces and supported TOC game-type filters. Client acceptance requires verification in the selected game version.

## Visual authoring

The toolbar inserts frames, buttons, text inputs, labels and checkboxes into standard FrameXML. The placement menu controls where elements go. The outline selects nested widgets and their parents. The On Click inspector connects named controls using Show, Hide, Toggle visibility, and Clear input. The IDE writes inline Lua and opens it in the source editor. Test actions interprets those supported operations on the canvas. Source edits stay undoable, and custom Lua is preserved.

The LLM Assistant accepts OpenAI-compatible connections and native Anthropic Messages. Its desktop service sends prompts and optionally the selected widget’s source. The assistant displays the response for review. Windows Data Protection encrypts explicitly saved provider keys under the current Windows account. The desktop backend decrypts each key for its configured provider and endpoint. The desktop smoke test verifies the transmitted request against a local test endpoint. [Anthropic Messages API](https://platform.claude.com/docs/en/api/messages) · [Gemini OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai)

## Assistant settings and tool execution

Copilot’s settings distinguish agents, instructions, skills, and prompts. Kilo Code exposes custom modes, rules, skills, provider settings, and MCP tool controls. Goblinator uses those workflow patterns with its existing Ask, Build, and Edit modes. Instructions and named prompt assets are managed in a user-profile library with optional workspace scope. Saved model profiles store connection metadata. The connection and tool session manage credentials separately. [VS Code agent customization](https://code.visualstudio.com/docs/copilot/concepts/customization) · [VS Code models](https://code.visualstudio.com/docs/agent-customization/language-models) · [Kilo custom modes](https://kilo.ai/docs/customize/custom-modes) · [Kilo rules](https://kilo.ai/docs/customize/custom-rules) · [Kilo skills](https://kilo.ai/docs/customize/skills)

Kilo’s chat webview sends requests through its extension host into a local runtime. Goblinator follows the same ownership pattern with Theia RPC. The left pane presents the conversation and composer. Assistant Settings opens as an editor tab with Connection, Task, Guidance, Tools & MCP, and WoW Reference pages. The settings editor and chat share the active connection, task selections, and prompt draft. The backend loads the saved configuration, supplies scoped context, adapts the provider protocol, and mediates tool calls. Each turn either returns text for Ask or passes structured output through the existing draft or edit validators before review. [Kilo VS Code extension architecture](https://kilo.ai/docs/contributing/architecture/vscode-extension)

The backend loads settings from `addon-studio-assistant.json` in the user profile. The current root is used to select global and scoped rules, and the selected agent and skills contribute guidance. Markdown imported through the settings form is editable before saving. A saved prompt inserts into the user’s prompt box. Ask saves chats and drafts per workspace in the profile’s `addon-studio-chats.sqlite` database. The sidebar restores the active chat and loads older messages on demand. Follow-up requests use the latest four completed text exchanges from the selected chat. Model and endpoint settings are managed on the Connection page. Build and Edit use the draft review and approval workflow.

The TypeScript MCP SDK connects to explicitly configured stdio and Streamable HTTP servers. Discovery lists tools, and the next request can offer only tools from the saved list of allowed names. The backend validates tool arguments against the advertised schema, limits tool calls to eight across four rounds, bounds text results, and closes the transport after the request. Bundled reference tools use the selected Goblinator build. Project tools use the captured manifest and already selected Edit buffers. The bundled stdio entry point exposes offline references to other MCP clients. Tool activity is visible in review, and external access tokens are session-scoped. [Tool inventory and MCP setup](assistant-research.md#what-ships) · [MCP TypeScript client](https://ts.sdk.modelcontextprotocol.io/client)

Ask requests use Server-Sent Events with Chat Completions and Anthropic Messages, and also accept regular JSON responses. The backend reconstructs text and tool calls from deltas, redacts session credentials before sending text across Theia RPC, and checks that tool calls have a completed provider turn. It sends request-scoped text updates and tool state changes. The sidebar batches Markdown rendering and ignores late events after a request ends. Raw HTML and embedded images remain inert. Build and Edit still validate complete proposal replies before review and show tool status while the request is running. [OpenAI stream events](https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events) · [Anthropic Messages streaming](https://platform.claude.com/docs/en/build-with-claude/streaming)

## Build-pinned WoW API evidence

The offline catalog contains 42,908 generated declarations across the pinned Forever, Retail, Mists Classic, Classic Era, and Burning Crusade Anniversary builds. The backend checks the exact build, interface, and commit before serving references. `npm test` verifies catalog counts, source links, restrictions, exact-symbol comparison, and API references in assistant requests. [Build coverage and sources](assistant-research.md#api-evidence-hierarchy)

Forever and Mists Classic use the WoWAddonAPIAgents package importer. The remaining three builds come from a verified Git tree and the pinned upstream extractor. The records describe signatures, events, types, and annotations in generated source. Handwritten Lua/FrameXML APIs, templates, computed references, callback paths, and addon permissions need further evidence. [Reproduce the catalogs](assistant-research.md#reproduce-the-offline-catalogs)

The assistant prefetches relevant declarations and uses the existing OpenAI-compatible prompt flow. Proposal review scans the proposed Lua, and the offline preview scans the sources loaded into the simulator. Their reference lists cover direct calls and literal event registration, with a cap on scanned text and displayed results. Source locations and declaration restrictions are independent of preview output and approval.

## Addon proposals

The **Build an addon** mode drafts a new addon from a description. The review tab shows the proposed layout and the three new source files. The selected client determines the manifest interface, and the manifest loads Lua before FrameXML so named handlers are available at load time.

| Action | Input | Result |
| --- | --- | --- |
| Generate proposal | Description, addon folder name, and WoW target | Model returns JSON with `summary`, `xml`, `lua`, and optional `savedVariables`. The IDE checks parsing and builds the manifest in memory. |
| Discard proposal | Open review | Drops the proposal without writing files. |
| Approve and create files | Reviewed source and a local workspace root | Writes one new addon directory using exclusive creation. Writes the manifest last and rolls back a failed creation. |

The model contract accepts one object such as `{"summary":"A checklist","xml":"<Ui …>…</Ui>","lua":"function Checklist_Load(self) end","savedVariables":["ChecklistDB"]}`. The model receives no workspace path, and the approval action uses the reviewed source directly. Tests cover malformed output, unsafe names and file references, concurrent approval, write failure and retry, and exact file contents. The desktop fixture’s FrameXML was checked against the five target schemas below.

The **Edit existing addon** mode finds the addon containing the current source file and shows the local Lua and FrameXML files available to share. The request includes checked files and their relative paths. An open editor supplies its current buffer. The approval path compares current disk and buffer content with the captured source before making changes.

| Action | Input | Result |
| --- | --- | --- |
| Propose edits | Description, target, and checked source files | Validates exact replacement snippets and displays the resulting file diffs and FrameXML layouts. |
| Discard proposal | Open review | Drops the proposal without modifying the files or buffers. |
| Approve and apply edits | Reviewed ranges and matching source snapshots | Applies one grouped Monaco edit across the affected buffers. The existing editor save policy determines when files are written. |

An edit response uses `{"summary":"Renames the button","files":[{"path":"UI/Panel.xml","edits":[{"before":"text=\"Next task\"","after":"text=\"Next objective\""}]}]}`. Unselected paths, repeated or overlapping matches, malformed XML, and invalid Lua are rejected. The renderer smoke test exercises opt-in sharing, unsaved context, preview, stale disk edits, approval, and grouped undo and redo.

## Lua simulation

**Run Lua preview** is available in Live View and Addon Proposal. The source loader reads the selected target’s TOC, local XML includes, and required sibling addons inside the workspace. It uses the English locale and prefers open buffers. Proposal review overlays the reviewed source in memory. The preview accepts up to 512 source files with 3 million characters per file and 24 million total, and creates up to 8,000 simulated widgets.

Each active preview has a separate process with a reduced Lua standard library, a heap limit, an instruction budget, an action timeout, and an idle timeout. The process receives source and interaction messages and returns widget state and diagnostics. Lua file access, networking, and host interop are unavailable through the exposed environment. Simulated game globals cover solo and guild-officer scenarios. Slash commands dispatch to the sandbox's registered handlers. Reset starts a fresh process. The canvas renders supported widget styles and reads addon-owned fonts and textures from the workspace. [Fengari](https://github.com/fengari-lua/fengari)

The simulator exercises common patterns such as `CreateFrame`, `SetScript`, and `RegisterEvent`. Local desktop tests verify click callbacks, named and CDATA FrameXML handlers, output, reset, and reviewed-source overlays. The compatibility baseline is the supported API subset. Client-specific behavior requires independent in-game testing. [Blizzard Callback Registry source](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_SharedXMLBase/GlobalCallbackRegistry.lua)

## Target evidence

| Profile | Source snapshot | Expected interface |
| --- | --- | --- |
| Retail | [12.1.7.71238](https://github.com/Gethe/wow-ui-source/blob/978ef21c3a9f4427064bea2bc5175aba034518b6/version.txt) | `120107` |
| WoW Forever | [1.60.1.71139](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/version.txt) | `16001` |
| Mists Classic | [5.5.4.71089](https://github.com/Gethe/wow-ui-source/blob/b440d809126599ab29ce7a85cb4be18266d48883/version.txt) | `50504` |
| Classic Era | [1.15.9.70576](https://github.com/Gethe/wow-ui-source/blob/4192ac60067fc55566182291bc67c85dd9b6794d/version.txt) | `11509` |
| Burning Crusade Anniversary | [2.5.6.70577](https://github.com/Gethe/wow-ui-source/blob/68e0a2ec559d9761dfc4e7f864c3944f9d758a49/version.txt) | `20506` |

Generated `FontString` and `CheckButton` elements passed validation against `Blizzard_SharedXML/UI.xsd` from all five snapshots. Runtime behavior still requires in-client verification.

## Remaining product milestones

- Add client-pinned FrameXML validation, template and asset lookup, and LuaLS diagnostics beyond the current lightweight editor completions. Verify target switching across representative projects.
- Extend visual authoring to resizing, relative anchors, editable appearance properties, additional events, action sequences and data bindings. Keep source edits narrow and undoable.
- Extend Lua simulation coverage for client-specific UI APIs, timers, events, and templates. Qualify an interactive addon panel against Forever, Retail, and a Classic client profile using independent simulator and client build metadata.
- Qualify native themes and third-party skin adapters against target-specific widget and asset sources. Add packaging and user-initiated deployment after those workflows have independent verification.
