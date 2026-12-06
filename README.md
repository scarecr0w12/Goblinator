# Goblinator

Goblinator is a Windows desktop workbench for building World of Warcraft addons. Open an addon folder, edit Lua, FrameXML, and TOC files, lay out controls visually, and try their behavior in an offline simulator. The optional LLM assistant can answer questions or propose changes for you to review in the editor.

**0.1.0** is the first development snapshot. See the [changelog](CHANGELOG.md) for the full feature inventory and the [user guide](docs/user-guide.md) for walkthroughs and limitations.

## Quick start

Use Node.js 24, npm, and the Windows C++ and Python tools described in the [build guide](docs/build-and-release.md#windows-prerequisites). From PowerShell, in a directory where you keep projects, run:

```powershell
git clone https://github.com/scarecr0w12/Goblinator.git
Set-Location Goblinator/spikes/theia-desktop
npm ci
npm run build
npm start -- fixture/StudioFixture
```

Open `StudioFixture.xml` in Explorer. In **Live View**, expand **Addon project** to inspect the selected client and manifest. Drag the Details button, then undo the change in the XML editor. Select **Run Lua preview** to load the sample and try its callbacks. For another project, use **File → Open Folder** and choose the addon directory.

## Features

| Area | What you can do |
| --- | --- |
| Addon workspace | Edit source side by side with Live View, inspect the target-specific TOC and ordered files, and reuse snippets in Lua, FrameXML, and TOC. |
| FrameXML designer | Place and move controls on a zoomable scene or grid, navigate the widget outline, and connect buttons to common actions. |
| Lua simulator | Run eligible Lua and FrameXML from open buffers or a proposal, interact with widgets, run simulated slash commands, and inspect output and errors. |
| Assistant | Connect a model, maintain workspace chat history, configure context and tools, and review new-addon drafts or diffs before approval. |
| API reference | Look up build-pinned declarations offline and see references used in prompts, proposals, and Lua preview. |

Client profiles cover WoW Forever, Retail, Mists Classic, Classic Era, and Burning Crusade Anniversary. Exact-build offline API catalogs ship for Forever and Mists Classic. The simulator covers a subset of the WoW API, including common UI and startup behavior. Game-client compatibility still needs verification on the intended client. [Client profiles and preview limits](docs/user-guide.md#client-profiles)

## Documentation

- [User guide](docs/user-guide.md) for Live View, Lua preview, the assistant, and snippets.
- [Build and release](docs/build-and-release.md) for Windows prerequisites, tests, and portable packaging.
- [Development guide](docs/development.md) for architecture, proposal contracts, and API data maintenance.
- [Forever qualification notes](docs/forever-addon-qualification.md) for historical checks against copied addon sources.
- [Artwork and font credits](spikes/theia-desktop/preview/assets/README.md) and [bundled API data license](spikes/theia-desktop/preview/api-data/WoWAddonAPIAgents-LICENSE.txt).

The project uses Electron and Eclipse Theia for the desktop shell, Monaco for editing, and Fengari for Lua simulation. See `spikes/theia-desktop/preview/` for the workbench source, `tests/` under the desktop package for automated tests, and `fixture/StudioFixture/` for the sample addon. When contributing, run the relevant checks in the build guide and describe how you reproduced or verified the change.
