# Windows 0.4.0-rc.3 qualification

On December 7, 2026, the Windows x64 desktop passed the checks below. The installer and application come from commit `197fc6c`. A fresh checkout built with Node 24.19.0 and npm 11.17.0. Both the source build and the packaged executable ran the desktop smoke suite with disposable profiles.

| Area | What passed |
| --- | --- |
| Automated suite | 71 tests, including diverged Git histories, interrupted CurseForge submissions, and rate limiting. |
| Project setup | Create a starter, reject a name collision, import an existing addon in place, open optional assistant connection settings, switch targets, and reopen a saved multi-root workspace. |
| Authoring and assistant | Repair a build-specific load error in Monaco, inspect and edit callbacks, rerun unsaved Lua, review a proposal, undo and redo, exercise local model and MCP fixtures, and restore chat state across restart. |
| Source control | Restricted Mode declined Git execution. After trust was granted, the packaged app staged a Lua file and displayed its staged diff. Two independent checkouts exercised commit, fetch, pull and push. A rejected push and fast-forward-only pull preserved both diverged branch tips. The packaged **Push current branch** action also authenticated to GitHub and published `codex/setup-wizard`. A separate remote-ref check matched the intended commit. |
| CurseForge | The packaged app reviewed a release and an existing file's metadata. A local HTTP server verified the author-token header, ZIP digest, multipart fields, release channel, manual-release flag, dependencies, and metadata-only update. A dropped response consumed the review and a fresh submission reported HTTP 429. |
| Bundled MCP server | The packaged stdio server reported RC.3, listed five reference tools and returned all five target profiles. |
| Windows artifacts | Opened the themed native welcome page. Verified the SHA-256 Authenticode signatures of setup, the embedded uninstaller, and the embedded desktop against the exported development certificate. The embedded executable and app archive matched the smoke-tested portable payload byte for byte. |

## Real addon copies

All three workspaces used the WoW Forever profile in Goblinator Live View. Edits stayed in the test workspaces.

| Addon | What the packaged desktop did |
| --- | --- |
| GuildOS | Diagnosed and repaired a missing manifest entry. Opened the **Close** handler at `GuildOS/UI/Window.lua:455` and exercised the edited callback after a rerun. |
| Hearthway with Hearthway_AuctionHouse | Diagnosed and repaired the missing sibling declaration. Opened **Refresh** at `Hearthway/Window.lua:604` and executed the edited callback. |
| Questie with QuestieDB | Opened `/questie` through Questie's own slash registration. **Find button handler** on **Icons** opened `Questie/Modules/Options/QuestieOptionsWindow.lua:166`. After an unsaved edit and rerun, clicking **Icons** printed the new marker. |

## Reproduce the checks

From `spikes/theia-desktop`, with the [Windows build prerequisites](build-and-release.md), run:

```powershell
npm ci
npm test
npm run build
npm run smoke
$desktop = (Resolve-Path 'dist/windows-0.4.0-rc.3/Goblinator-win32-x64/Goblinator.exe').Path
npm run smoke -- 'dist/rc3-desktop.png' $desktop
node scripts/smoke-questie.cjs '<parent containing Questie and QuestieDB>' $desktop 'dist/rc3-questie'
```

The packaged commands require the candidate desktop. Build a new one with `npm run package:windows -- -DevelopmentSign`. Each development signing run creates a new certificate and checksum. The installer tested here has SHA-256 `28e26589363ff4abfadc03b49b16588c7366860b40808e1980b46348dae23740` and signer thumbprint `397E88E882D80AD2375BE9594A229163B3273458`.

## Remaining acceptance

A clean Windows 11 upgrade and uninstall of RC.3, a publicly trusted publisher signature, hosted-model credentials, live CurseForge project acceptance, and in-game compatibility remain separate checks. Test the CurseForge service with an authorized project's held alpha before relying on it for a public release.
