# Goblinator development roadmap

December 7, 2026 · Windows desktop

## Next release in development

The first milestone takes an author from a broken checkout to the responsible source, or from a working button to an observable edit. It builds on the editor, project picker and Lua worker already in Goblinator. The [author research and adversarial review](addon-author-workflows-and-product-direction.md) explains the priorities.

| Work item | Implementation in this checkout | Acceptance |
| --- | --- | --- |
| Explain the first load blocker | Live View resolves the selected build’s TOC, required sibling addons, and local XML includes. Errors carry the build, manifest and referring line. A matching external in an addon-root package file adds a hint. Startup errors in simulated Lua survive subsequent log output. | On a checkout that works for Forever and fails for Retail, follow a missing script from the Retail TOC to the referring XML line. Fix the reference in an unsaved editor, rerun, and see the panel load. Cover a missing required sibling, an optional dependency, a dependency cycle, and a target exclusion separately. |
| Edit a working click handler | **Find button handler** resolves a simulated button’s current callback to its Lua definition or inline XML script. **Rerun preview** rebuilds the original addon from its current editor buffers. The project starter and bundled fixture include working buttons. | Open the handler, change what the button displays, rerun, and click. The edited behavior must be visible with Auto Save off. Verify named functions, inline handlers and Lua-created buttons. |
| Qualify the workflow with authors | Pending user evaluation. Use a starter, a supported Lua-first addon, a modular checkout, and an addon that reaches a simulator limitation. | Have first-time authors edit and undo a button unaided. Have maintainers diagnose the first causal failure and demonstrate a repair. Record time, incorrect attributions and where users stop. Compare with the current release and their usual editors. |

The first increment diagnoses source loading and simulated startup. An interface-number mismatch is visible in the project panel. Actual client settings or game behavior can determine whether an addon runs there. Package hints inspect existing declarations locally. More complex layouts, multiple callbacks on one click, and full package assembly remain follow-up work.

**Verified December 7.** All 67 automated tests passed. The Windows x64 portable desktop smoke test opened the same fixture under Forever and Retail, followed the Retail failure to `Imports.xml:2`, repaired the include in an unsaved buffer, and ran the addon. It also opened a button’s Lua function, changed its result, reran, and confirmed Undo restored the original result. A project created through **Projects** ran its starter button on the selected Retail profile. This qualifies the offline development build. The author pilot remains pending.

The Windows candidate has since passed the two workflows on GuildOS and modular Hearthway copies. Questie's first natural startup failure opens at the AceGUI caller. Its tracker handler passed with synthetic quest state in a separate full copy. The next acceptance step is the first-time author pilot. [0.4.0-rc.1 addon qualification](windows-0.4.0-rc.1-qualification.md)

## Source control and addon distribution

The [RC.3 Windows qualification](windows-0.4.0-rc.3-qualification.md) records the packaged workflows, failure scenarios and remaining external checks.

The RC.3 development preview adds two commands to the **File** menu and command palette.

| Author task | Preview workflow | Remaining acceptance |
| --- | --- | --- |
| Collaborate on GitHub | Open a checkout, initialize the current folder, or clone a GitHub repository into an empty workspace. Review working and staged diffs, stage individual files, commit, fetch, pull, and push the current branch to origin. Git supplies credentials through the author's existing credential manager or SSH setup. | Authenticated GitHub push passed on the preview branch. Check the author experience on a repository that requires pull requests. |
| Release an addon to CurseForge | Select an existing CurseForge project by ID. Choose a workspace addon folder or prepared ZIP, supported game versions, release channel, changelog and optional project relations. Review the exact file list and digest before uploading. The response supplies the uploaded file ID. Authors can also review and update an existing file's release metadata by ID. | Verify a held alpha with a consenting project's author token and check the resulting file in the author console. |
| Set up a development machine | Follow the themed Windows wizard, then create or import an addon, choose its target, and optionally open LLM connection settings. | Use a publisher identity and test public distribution before promoting the development-signed preview. |

For addons with packager instructions or custom assets, select the ZIP produced by the project's release build. The simple-folder packager picks up game assets, source, manifests and license notices and shows each included file. Git actions apply to the repository shown in Source Control, including already-staged changes. The CurseForge token stays in the open publishing session. The project ID is remembered per workspace folder. [CurseForge author upload API](https://support.curseforge.com/support/solutions/articles/9000197321-curseforge-upload-api)

## Subsequent milestones

| Sequence | Decision and deliverable | Evidence to move forward |
| --- | --- | --- |
| 2. Follow the first recurring blocker | Add **repeatable scenarios** if authors repeatedly rebuild the same UI state, **staged package inspection** if missing materialized libraries stop work after diagnosis, or **client trace intake** if the remaining failures require client-only state. | Collect the failed step on multiple real addons. Compare a focused prototype against the author’s current workaround. Keep a correct “unavailable in simulation” diagnosis separate from a successfully completed interaction. |
| 3. Improve source and runtime coverage | Evaluate a WoW language server for cross-file symbols and a replaceable simulator backend on pinned fixtures. Add the integration that measurably improves the selected workflow. | Check exact target mapping, dirty buffers, load order, callback locations, diagnostics, feedback time and undo on the same source copies. |
| 4. Extend distribution or authoring surfaces | Consider headless scenario execution, broader layout inspection, or distribution integration when repeated use warrants it. | Require a demonstrated author task and an acceptance fixture for each investment. |

The comparative pilot in the [research report](addon-author-workflows-and-product-direction.md#pilot-that-can-overturn-the-recommendation) supplies the decision criteria for the next milestone.
