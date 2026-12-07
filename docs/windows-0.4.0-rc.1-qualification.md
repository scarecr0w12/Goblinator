# Goblinator 0.4.0-rc.1 addon qualification

The Windows candidate targets the authoring workflow in Live View. The selected profile for these runs was WoW Forever 1.60.1.71139, Interface 16001. All interactive checks ran in Goblinator with autosave off and a separate workbench profile for each case.

| Input | Load diagnosis and recovery | Live View handler |
| --- | --- | --- |
| GuildOS 2.9.21 | Added a missing Lua entry at line 1 of the copied GuildOS.toc. The diagnostic showed the selected build, missing path, manifest and line. Opening that line and removing the entry in the editor let startup complete. | In the Guild officer scenario, `/gos` opened the guild window. Find button handler on Close opened `UI/Window.lua:455`. A marker inserted into the callback ran on the next Close click after rerun. |
| Hearthway 0.1.0 with Hearthway_AuctionHouse 0.1.0 | Added a missing required sibling to line 1 of the Auction House manifest. Opening and clearing the declaration in the editor restored startup from that manifest. | `/hearthway` opened the shell. Refresh resolved to `Hearthway/Window.lua:604` in the core addon. Rerun kept the Auction House manifest selected and executed the edited callback. |
| Questie v12.18.0 | An injected missing file resolved to `Questie_Forever.toc:1`. After correcting the open buffer, the first natural failure resolved to `Libs/AceGUI-3.0/AceGUI-3.0.lua:48`, where AceGUI asks for a GameTooltip. The source link opened that file. | The normal `/questie` command yielded zero visible buttons. In another full copy, a test-only file created one real tracker row with synthetic quest state. Its Expand button opened `Modules/Tracker/LinePool/ExpandQuestButton.lua:51`. After rerun, a click executed the unsaved marker and the original code set `collapsedQuests[7]` to true. The full startup diagnostic remained visible. |

The controlled Questie run appended a driver to the copied Forever manifest. It supplied the quest ID, profile, expansion state, combat queue and refresh observer, and invoked Questie’s own button constructor. An additional small project ran the same callback using only Questie’s unmodified loader and button source. These cases qualify source navigation and rerun for that component. Full Questie startup and normal tracker construction remain open.

For each callback, the check compared the Lua file on disk before and after the edit. For each manifest recovery, the injected fault remained on disk after the editor correction. The inputs comprised 872 files across the three addons and Hearthway's sibling module. GuildOS's companion inbox was replaced with an empty fixture in each copy. The game client was never launched or controlled.

## Changes exercised

- Simulate the player identity and US region lookups used by embedded libraries.
- Report unsupported frame types with their name and addon call site so the author can open the failing line.
- Support raising a preview frame among peers, as used by GuildOS’s solo guild finder.

The release directory holds the installer, checksum, portable package and packaged verification record. The unit suite and the general packaged smoke exercise other editor, assistant, project and preview workflows independently of these addon cases.
