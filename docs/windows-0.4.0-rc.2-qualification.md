# Goblinator 0.4.0-rc.2 for Windows x64

The three addon checks ran on December 7, 2026 with the executable extracted from the RC.2 installer. Each used a fresh addon copy, its own editor profile, autosave off, and the WoW Forever 1.60.1.71139 target (Interface 16001).

| Addon | Action in the packaged desktop | Observed result |
| --- | --- | --- |
| GuildOS 2.9.21 | Open the line-1 diagnostic for a missing file in the copied manifest. Repair it in Monaco, rerun, and open `/gos` in the Guild officer scenario. Inspect and edit **Close**. | **Find button handler** opened `GuildOS/UI/Window.lua:455`. After rerun, clicking Close printed the marker from the unsaved edit. |
| Hearthway 0.1.0 with Hearthway_AuctionHouse 0.1.0 | Repair a missing sibling declaration at line 1 of the copied Auction House manifest. Open `/hearthway`, then inspect and edit **Refresh**. | The editor opened `Hearthway/Window.lua:604` in the core addon. The next run kept the Auction House manifest selected, and clicking Refresh executed the edit. |
| Questie 12.18.0 with QuestieDB | Open the copied AddOns parent, select `Questie_Forever.toc`, start Live View, and enter `/questie`. Use **Find button handler** on **Icons**, type a print call in Monaco, select **Rerun preview**, and open `/questie` again. | General settings appeared on both launches. The editor landed at `Questie/Modules/Options/QuestieOptionsWindow.lua:166`. The marker was absent before the second Icons click. That click printed `EDITED_QUESTIE_ICONS_HANDLER` and displayed the Icons pane. |

The Questie run used its own slash registration, database, settings window and button. Its 499 files and QuestieDB’s 66 files matched the installed folders byte for byte after the run, including the manifests and edited Lua file. No test driver was added. For GuildOS and Hearthway, only the seeded manifest defects remained in the disposable test copies. The copied GuildOS companion inbox was emptied before testing. The installed sources for all five folders matched their recorded SHA-256 hashes and timestamps after the tests.

## Build and package checks

- Built from the RC.1 tag with the Questie changes and a clean lockfile install. All 68 tests in the release checkout passed.
- Verified both packaged manifests report `0.4.0-rc.2`, the packaged runtime and codec sources match the release checkout, and all 94 files of the portable app match the extracted installer payload by SHA-256.
- The general smoke passed on the portable executable, including source-linked load repair, handler editing, chat restart, and project selection. The packaged reference server reported RC.2, listed five tools, and returned all five target profiles.
- The Windows x64 installer is unsigned. Setup wizard, upgrade, uninstall, and in-game behavior were outside this run.

The local release directory is `spikes/theia-desktop/dist/windows-0.4.0-rc.2`. Its `verification` folder contains the per-addon results, screenshots, and check logs. Installer SHA-256 is `e80f7bbaabaf63599a099a27a718509be021dee48edb4d2be63673a0fef5b895`.

To repeat the driver-free Questie check, run this from `spikes/theia-desktop`. Supply a directory containing the two complete addon folders and the executable from the candidate you want to test.

```powershell
node scripts/smoke-questie.cjs '<copied AddOns parent>' '<path to Goblinator.exe>' '<evidence directory>'
```
