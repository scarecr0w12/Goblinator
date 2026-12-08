# Changelog

Notable user-facing changes are recorded here. Goblinator uses [Semantic Versioning](https://semver.org/) and tracks changes for the next snapshot under **Unreleased**.

## [Unreleased]

## [0.4.0-rc.4] - 2026-12-07

- Updated the ZIP libraries used by CurseForge publishing (`adm-zip` 0.6.1) and Theia’s FFmpeg setup (`unzipper` 0.12.5) to address the reported archive-handling advisories. Mocha’s diff reporter now uses the patched `diff` 8.0.4.
- Save and forget provider API keys per profile on Windows. Saved keys are encrypted for the current Windows account and bound to the configured provider and endpoint.
- The assistant validates addon proposals after tool use and can request one corrected draft before showing it for review.

## [0.4.0-rc.3] - 2026-12-07

- Windows setup uses the Goblinator theme. Create a starter or import an existing addon in place, select its WoW target, and optionally open LLM connection settings. The development-signing option signs setup, the desktop, and the uninstaller.
- **File → Source Control** adds GitHub clone and origin setup, working and staged diffs, staging, commits, fetch, fast-forward pull, and push. Git operations honor workspace trust.
- **File → Publish to CurseForge** lets authors review and upload an addon folder or built ZIP to an existing project. Select game versions, a channel, dependencies and a manual-release hold, or update a file’s metadata by ID. [Windows qualification and test limits](docs/windows-0.4.0-rc.3-qualification.md)

## [0.4.0-rc.2] - 2026-12-07

- Live View opens Questie 12.18.0 settings on WoW Forever when the workspace includes QuestieDB. The simulator supports its tooltip and settings widgets, reads its database records, and advances its login callbacks.
- Authors can use **Find button handler** on the Icons tab, edit the callback, and exercise the unsaved change after **Rerun preview**.

## [0.4.0-rc.1] - 2026-12-07

- Live View identifies the selected build and manifest when addon loading fails. Open a source-linked diagnostic, correct the current editor buffer, and rerun the same entry point.
- Use **Find button handler** to open the active Lua callback for a simulated button. Rerun after an edit, then click the button to exercise the change.
- The simulator supplies character and region lookups used by AceDB, supports raising GuildOS frames, and identifies the addon line requesting an unsupported widget. Full Questie startup currently reaches an unsupported GameTooltip in AceGUI. [Addon qualification](docs/windows-0.4.0-rc.1-qualification.md)

## [0.3.2] - 2026-12-06

### Security

- Replace legacy `glob` 7 and 8 with `glob` 14.0.6. The compatibility adapter preserves the callback and synchronous interfaces used by Theia localization, build cleanup, and the Windows Recycle Bin integration. [Glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)

## [0.3.1] - 2026-12-06

### Security

- Update desktop and build dependencies to remove affected versions for 49 reported advisories, including all 19 high-severity alerts. The updates cover DOMPurify, WebSocket transport, schema validation, archive extraction, serialization, glob matching, and UUID generation.
- A medium-severity advisory remains for the legacy `glob` copies used by Theia dependencies that require the older API. [Glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)

### Changed

- Building from source now requires Node.js 24.15 or later in the 24.x line for the updated native build tooling.

## [0.3.0] - 2026-12-06

### Added

- Browse six bundled agents, three baseline rules, eleven skills, and six prompt templates in **Guidance**. Search by category, read the instructions and source links, and use **Customize a copy** to create an editable entry. Select up to four skills for a task.
- Add exact-build offline API catalogs for Retail, Classic Era, and Burning Crusade Anniversary alongside WoW Forever and Mists Classic. **WoW Reference** searches 42,908 build-pinned declarations, compares exact symbols across clients, and searches bundled development guides.
- Offer ten built-in assistant tools for WoW reference research and scoped project checks. Project tools can inspect the shared manifest, read selected Lua and XML, validate source, summarize simulated startup, or plan a package inventory.
- Export the five read-only WoW reference tools through a bundled stdio MCP server. The Windows package can serve these tools to another MCP client using its own Electron runtime.

### Changed

- Give **Task**, **Connection**, **Guidance**, **Tools & MCP**, and **WoW Reference** their own Assistant Settings pages. Existing custom guidance, saved provider profiles, and external MCP configurations remain in the local profile.
- Choose built-in tools and opt in to an external MCP server for each request. Use **Request activity** to review applied guidance and tool calls. Project tools and external servers run on separate requests.

### Verification scope

- The catalogs describe declared contracts on the pinned builds. Game-client access, later patches, and behavior outside the Lua simulator require separate verification. [Client profiles and API reference](docs/user-guide.md#client-profiles) · [Assistant and MCP implementation](docs/assistant-research.md)

## [0.2.0] - 2026-12-06

### Added

- Choose a project when Goblinator starts. Open an existing addon folder, open a saved `.code-workspace` or `.theia-workspace`, or pick from the five latest projects. Reopen the picker with **File → Open Project…**.
- Create a starter addon in its own folder with a target-specific TOC, Lua source, and editable FrameXML. Folder creation protects existing files and requires no model connection.
- Remember the Live View WoW target for each opened folder or workspace file. Explicit folder and workspace arguments still open directly.
- Original goblin machinist artwork and brass-and-malachite trim for the project picker, with matching accents across the Iron & Ember workbench and Live View.

## [0.1.1]

### Added

- A guided Windows x64 installer with folder selection, a Start menu shortcut, and Installed Apps registration. Uninstall removes the application and shortcut while keeping the workbench profile.
- Original goblin workshop artwork for the project and Live View, a matching goblin-and-cog emblem for the workbench and setup wizard, and a multi-resolution Windows application icon.
- One Windows packaging command produces the portable app, setup executable, and installer SHA-256 checksum.

## [0.1.0]

Initial Goblinator snapshot for Windows x64. This version brings together the functionality developed under the Addon Studio name.

### Added

#### Desktop workbench and addon source

- Open and edit normal addon folders in a desktop workbench with Explorer, Monaco editors, a command palette, and docked panels. The bundled Iron & Ember theme includes original fantasy artwork and a switchable workbench theme.
- Inspect addon metadata, declared interfaces, and ordered files for five pinned client profiles. Manifest resolution handles edition and family variants, game-type and locale filters, path substitutions, and required addon metadata.
- Get source-aware suggestions for nearby Lua declarations, common WoW APIs, events, widget methods and handlers, FrameXML tags and attributes, and TOC metadata.
- Capture editor selections as reusable snippets. Search, favorite, edit, and insert snippets from the local library or use them in editor completions.
- Follow the bundled `StudioFixture` sample to try target switching, FrameXML editing, visual actions, and Lua callbacks.

#### Visual FrameXML design

- Preview supported FrameXML layouts beside the source. Use Scene or Grid, zoom from 50% to 200%, and select nested widgets on the canvas or in the outline.
- Click or drag to place frames, buttons, inputs, text labels, and checkboxes. Choose automatic, canvas, or explicit parent placement and optionally snap new anchors to an 8 px grid.
- Move supported anchors with the pointer or arrow keys. Hold Shift to nudge by ten units. Layout changes update the active editor buffer and work with Undo.
- Wire buttons to show, hide, or toggle named controls, or clear a named input. Jump to a widget or handler in source, preserve custom handlers, and try supported actions before saving.

#### Interactive Lua preview

- Run Lua and FrameXML in Live View or directly from an addon proposal. Preview uses the selected TOC, workspace includes and required sibling addons, current editor buffers, and any reviewed in-memory changes.
- Try Lua-created and FrameXML widgets, inline and named callbacks, startup events, push buttons, input fields, checkboxes, sliders, and registered slash commands. Select solo or guild-officer simulation, inspect printed output and errors, and reset the runtime.
- Render supported addon-owned BLP and TGA textures, TTF and OTF fonts, and widget styles. The preview uses a separate bounded Lua process and keeps interactions in simulated state.

#### LLM assistant and proposal review

- Use a dedicated chat sidebar and settings editor. Connect via OpenAI-compatible or Anthropic protocols, with presets for OpenAI, Anthropic, Gemini, Ollama, and OpenRouter. Test a connection and cancel active requests.
- Stream Ask replies with Markdown and syntax-highlighted code. Inspect live and completed tool activity. Reopen workspace chats with their drafts after restart, search history, load earlier messages, and pin, rename, archive, restore, or delete chats.
- Save provider profiles, agents, rules, skills, prompt templates, and MCP server definitions. Use global or workspace-scoped guidance, import open Markdown into settings, and opt into sending selected widget source.
- Discover tools from stdio or Streamable HTTP MCP servers and allow selected tools for the next request. Enable built-in WoW API lookup independently. Provider keys and MCP tokens are session settings.
- Describe a new addon and review its proposed layout, Lua, FrameXML, and target-specific TOC. Preview the proposal before approving creation of a new addon folder.
- Select existing Lua and FrameXML files to share, including unsaved buffers. Review per-file diffs and updated layouts, run the proposed behavior, and approve as one undoable editor operation. Approval detects source changes made after proposal generation.

#### Offline WoW API evidence

- Look up symbols, events, and namespaces by exact build for WoW Forever `1.60.1.71139` and Mists Classic `5.5.4.71089`. Results include signatures, source locations, and documented restrictions where available.
- Attach bounded API references to assistant requests and inspect references in proposed Lua and the actual sources used for a simulation. The review reports unresolved calls and literal event registrations.

### Changed

- The desktop product, Windows executable, and command-palette category now use the Goblinator name. The existing Theia configuration directory and application data filenames remain readable by the workbench.

### Known limitations

- Static design editing supports a subset of FrameXML layout. Multiple anchors, external anchors, relative dimensions, and template inheritance require source-level editing or wider runtime coverage.
- The simulator supplies a subset of client state and APIs. Blizzard assets, full SavedVariables persistence, and client-specific permissions and timing require separate client testing.
- API catalogs and completion suggestions cover different scopes. Exact-build API evidence is limited to the two bundled snapshots, and completions are lightweight. The [user guide](docs/user-guide.md#client-profiles) lists the supported profiles and coverage.

### Verification

- All 57 Node tests passed. The Windows x64 package reports product and file version `0.1.0` and passed the desktop smoke suite with a local mock provider and disposable profiles.
