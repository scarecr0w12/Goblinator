# WoW Forever addon qualification

These historical results come from Addon Studio builds that preceded Goblinator 0.1.0. Referenced screenshots, packages, and copied addon workspaces are local test artifacts under `spikes/theia-desktop/dist/`.

## Questie settings and Lua handler editing

On December 7, 2026, the Goblinator development build opened Questie 12.18.0 settings with `/questie` on WoW Forever 1.60.1.71139. The workspace contained complete copies of the installed Questie and QuestieDB folders. Live View followed the Forever manifests, read the real database records, and ran the addon's login callbacks for a simulated solo character. The 385 selected Lua and XML files loaded. The General pane displayed its settings, including **Show Questie Map Button**.

With autosave off, **Find button handler** on the **Icons** side tab opened `Questie/Modules/Options/QuestieOptionsWindow.lua` at line 166. The test typed a print call in Monaco, chose **Rerun preview**, reopened settings with `/questie`, and clicked **Icons**. The edited callback printed its marker and opened the Icons pane. SHA-256 comparisons matched all 499 Questie and 66 QuestieDB files across the installation, the copied workspace, and the test workspace. No helper addon was loaded. Client-supplied icon textures can appear as text labels. The check covers the offline settings workflow.

To repeat the desktop test, build from `spikes/theia-desktop` with `npm run build` and run `node scripts/smoke-questie.cjs "<parent folder containing Questie and QuestieDB>"`. The script makes fresh copies and an isolated editor profile. The run's screenshots and `result.json` are under `dist/questie-smoke/run-dGLW8d`. To try it by hand, open the copied parent folder in Goblinator, open `Questie/Questie_Forever.toc`, and start Live View.

## Pin and archive saved chats

December 6, 2026. All 57 automated tests and the packaged Windows smoke test passed. The smoke test pinned and unpinned an older chat, archived the open conversation, restored its messages and draft, and confirmed that pin order and archive membership persisted after relaunch. It also restored an archived draft using the picker after restarting. Store tests checked workspace isolation, retained pins on restore, and migration of the previous database format with its transcript, target, and draft intact. Pinned chats (`spikes/theia-desktop/dist/chat-organization-evidence/packaged-smoke-pinned-chats.png`) ·  Archived chats (`spikes/theia-desktop/dist/chat-organization-evidence/packaged-smoke-archived-chats.png`)

## Rename and delete saved chats

December 6, 2026. All 55 automated tests and the packaged Windows smoke test passed. The smoke test renamed the active chat in the history picker and checked that its transcript and draft survived. It canceled a deletion with the keyboard, checked that the search and draft were preserved, then confirmed deletion and checked that a fresh chat opened. After relaunch, the renamed chat could resume and the deleted chat was absent. History picker (`spikes/theia-desktop/dist/chat-history-management-evidence/packaged-smoke-chat-history.png`)

## Saved chats and desktop restart

December 6, 2026. All 53 automated tests and the packaged Windows smoke test passed. The smoke test created two chats, used the header search to switch between them, and verified that each retained its own transcript and draft. After closing and relaunching Addon Studio with the same profile, it recovered the last selected chat, an interrupted streamed answer, and a draft entered just before closing. A follow-up sent the selected chat’s completed exchanges to a local model fixture. The same run covered Forever proposal review and offline Lua preview. Chat history picker (`spikes/theia-desktop/dist/chat-history-evidence/packaged-smoke-chat-history.png`)

## Streaming chat and live tool activity

December 6, 2026. All 51 automated tests and the packaged Windows smoke test passed. The smoke test held the model stream open to verify that formatted text appeared before completion, then checked Lua highlighting and list formatting. It observed a real local MCP fixture transition from Running to Completed while the follow-up response was pending. Stopping an open stream preserved its visible partial reply and excluded that turn from the next provider request. The run also verified the Forever proposal review and offline Lua preview. OpenAI-compatible and Anthropic protocols were exercised with fixtures. Chat screenshot (`spikes/theia-desktop/dist/streaming-chat-evidence/packaged-smoke-llm.png`) ·  Live tool activity (`spikes/theia-desktop/dist/streaming-chat-evidence/packaged-smoke-tool-activity.png`)

## Separate Assistant Settings page

December 6, 2026. All 45 automated tests and the packaged Windows smoke test passed. The smoke test verified that chat has its own composer with no settings fields and that the gear opens Assistant Settings in the editor area. Closing and reopening Settings preserved the conversation, prompt draft, and active session key. The same run exercised provider setup, scoped task context, stdio MCP, and the Forever proposal and preview. Chat sidebar (`spikes/theia-desktop/dist/assistant-settings-evidence/packaged-smoke-llm.png`) ·  Settings page (`spikes/theia-desktop/dist/assistant-settings-evidence/packaged-smoke-assistant-settings.png`)

## Assistant sidebar and MCP follow-up

December 6, 2026. All 45 project tests and the packaged Windows smoke test passed. The smoke test opened the assistant from the left activity bar while Live View remained visible on the right. It configured a saved provider, agent, scoped rule, skill, prompt, and stdio MCP server. It discovered the server's two fixture tools, allowed one, and checked that the mock model received only that tool and could use its result. The follow-up used the chat history with tool access cleared. The Forever fixture passed addon proposal approval, edit review, undo/redo, and the offline preview. Separate protocol tests exercised Streamable HTTP and stdio MCP, native Anthropic tool messages, and cancellation against fixtures. Sidebar screenshot (`spikes/theia-desktop/dist/assistant-evidence/sidebar-packaged-llm.png`) · [Assistant usage guide](user-guide.md#configure-the-assistant)

## Build-pinned API lookup follow-up

December 6, 2026. All 40 project tests and the packaged Windows desktop smoke test passed. The test queried `ADDON_LOADED` offline before configuring a provider, checked the Forever `1.60.1.71139` source link and event signature, and verified that the assistant sent the same evidence to the local mock provider. The generated `QuestNotes` fixture used interface `16001`. Proposal review and offline preview both linked the event to `QuestNotes.lua:11`. The simulator fired the fixture's startup callback, reported the selected build, and updated the Lua counter in response to clicks. The smoke test also verified proposal approval, the edit review, and grouped undo and redo. Game-client behavior and hosted model behavior remain outside this run. Windows package (`spikes/theia-desktop/dist/wow-api-evidence/`) · [API lookup workflow](user-guide.md#look-up-wow-apis)

## Interactive Live View follow-up

December 6, 2026. The packaged Windows build is in `spikes/theia-desktop/dist/liveview-windows`. This follow-up used separate copies of the installed addons. The Forever preview supplies the Camelot project ID from the client source for build 1.60.1.71139. [Blizzard project constants](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_ProjectConstants/Camelot/ProjectConstants.lua)

| Copied addon | Live View result |
| --- | --- |
| GuildOS 2.9.21 | Opened through `/gos` as a simulated Guild officer. Navigated through Officers’ Room to Recruiting, toggled recruiting, changed the interval to 380 seconds, typed a message, saw its generated channel preview, and saved it to simulated state. |
| AbattisLayerSwap | `/als` opened the addon’s layer bar. Layer discovery requires game state. |
| Whisperer | `/whisperer` opened the addon’s window with Feed, Peers, Settings, and Diagnostics. |
| Hearthway | `/hearthway` opened the addon’s shell. |
| Hearthway Auction House | The simulator loaded the required Hearthway sibling first. The Auction House tab opened the plugin’s read-only purchase draft panel. |
| Pawn | The installed TOC passed locale filtering. Live View rendered some FrameXML controls. Full Lua startup still requires Blizzard stat and item-tooltip strings. |
| Questie | The simulator read the Forever TOC and its local XML dependencies. The full UI still depends on Blizzard map, quest log, item, and tooltip APIs beyond the simulator’s coverage. |

GuildOS used a disposable empty companion Inbox. The dark comparison set a synthetic `GuildOSDB.darkMode` in an unsaved editor buffer with Auto Save disabled. The addon supplied its own fonts and textures. The test used synthetic character and guild data and kept recruitment actions inside the simulator. The game client and the user's SavedVariables were outside the test scope.

The ignored run directory at `spikes/theia-desktop/dist/liveview-qualification-2026-12-06` contains the Windows desktop results, the dark GuildOS screenshot, and the copy integrity evidence. See the initial run below for the previous source limits and function-level probes.

All 34 project tests and the packaged desktop smoke test passed. A post-run SHA-256 comparison matched 353 GuildOS files against the installed addon, excluding the companion Inbox. For the other six addons, all 576 installed files matched the new pre-run hashes and modification timestamps, and their copies matched the same content.

## Initial run

December 6, 2026. The packaged Addon Studio Windows build in `spikes/theia-desktop/dist/lua-preview` ran the checks below with its WoW Forever profile, build `1.60.1.71139`, and interface `16001`. This is the profile bundled with the tested build. Testing took place in Addon Studio with disposable source copies and fresh Restricted Mode profiles, with Auto Save disabled.

### Installed-copy results

The project panel selected the TOC listed below for each addon, displayed interface `16001`, and matched the ordered file list from the copied TOC. The entry counts are what the IDE listed, including unresolved directives where reported.

| Addon | Version | Selected TOC | Entries | Live View result |
| --- | --- | --- | ---: | --- |
| AbattisLayerSwap | 1.0.0 | `AbattisLayerSwap.toc` | 3 | Startup errors reached missing `SlashCmdList` and `time` globals. No visible widgets rendered. |
| Whisperer | 0.1.0 | `Whisperer.toc` | 4 | Startup errors reached missing `IsLoggedIn` and `UnitFullName` globals. No visible widgets rendered. |
| Hearthway | 0.1.0 | `Hearthway.toc` | 7 | Startup errors reached missing `C_AddOns` and `SlashCmdList` globals. No visible widgets rendered. |
| Hearthway Auction House | 0.1.0 | `Hearthway_AuctionHouse.toc` | 3 | Its TOC declares Hearthway as a dependency. Opening the module separately left the `Hearthway` global unavailable. No visible widgets rendered. |
| Pawn | 2.14.12 | `Pawn.toc` | 22 | Full Lua preview reached the source limit. Ten locale directives were unresolved. Static design view rendered 25 widgets in `PawnUI.xml`; 17 FrameXML elements were omitted for missing literal dimensions. |
| Questie | 12.18.0 | `Questie_Forever.toc` | 227 | The IDE selected the Forever-specific TOC. Full Lua preview reached the source limit. |

The Pawn design test selected `PawnUIFrame`, pressed Right in the preview, and verified that its horizontal anchor offset changed from 0 to 1. Undo in the source editor restored the original offset. The saved copy of `PawnUI.xml` retained its original bytes.

### Button-driven function checks

The separate `ForeverFeatureProbe` workspace loaded four Lua modules whose SHA-256 hashes matched the addon source copies. A small test panel called the functions from actual button callbacks in Live View. The panel supplied a fixed clock, a synthetic character and plugin list, and a fixed money balance. The assertions exercised the copied Lua functions using those inputs.

| Probe | Result |
| --- | --- |
| AbattisLayerSwap | Passed layer request parsing, advertising filtering, and the rank and count of two observed layer IDs. |
| Whisperer | Passed chat packet round-trip, rejection of an unsupported channel, and valid UTF-8 truncation within the 240-byte packet limit. |
| Hearthway | Passed crafting profile preview, detection of an incompatible plugin and a required reload, and custom profile naming, duplicate rejection, and deletion. |
| Hearthway Auction House | Passed purchase draft cost and shortfall calculation, rejection of fractional quantities, and the arithmetic bound. |

All 30 project tests passed. The packaged smoke test also passed visual authoring, proposal review and approval through a local mock endpoint, undo and redo, and interactive Lua in Live View and proposal review.

### Source integrity and evidence

Before testing, every copied file matched the corresponding installed file by SHA-256. After testing, all 576 installed files still matched their original names, lengths, hashes, and modification timestamps. All six clean copies still matched the original content. The function panel and its mocks live in a separate workspace. The WoW client was outside the test scope.

The ignored run directory at `spikes/theia-desktop/dist/forever-qualification-2026-12-06` contains the six copies, the source-integrity baseline, the desktop and feature result JSON, the two test scripts, and the function-panel screenshot.
