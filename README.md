# Goblinator

Goblinator is a Windows desktop workbench for World of Warcraft addons. Edit Lua, FrameXML, and TOC files, design addon interfaces visually, and exercise callbacks in an offline Lua simulator. The optional assistant answers questions and proposes changes you can preview and review before applying them.

[Download Goblinator 0.3.2](https://github.com/scarecr0w12/Goblinator/releases/tag/v0.3.2) · [User wiki](https://github.com/scarecr0w12/Goblinator/wiki) · [Issues](https://github.com/scarecr0w12/Goblinator/issues) · [Discussions](https://github.com/scarecr0w12/Goblinator/discussions) · [Changelog](CHANGELOG.md)

![Full-screen Goblinator workbench with Explorer, the StudioFixture XML editor, and the Live View designer](docs/wiki/media/workbench.png)

## Preview 0.4.0-rc.4

[RC.4 for Windows x64](https://github.com/scarecr0w12/Goblinator/releases/tag/v0.4.0-rc.4) includes the ZIP dependency security fixes and encrypted provider-key storage. The preview adds guided workspace import, optional LLM setup, GitHub source control, and direct CurseForge publishing. **File → Source Control** opens the Git workflow. **File → Publish to CurseForge** shows the exact files and digest before an upload. Live View also links a selected build’s load failure or a simulated button’s Lua handler to the editor. The download above is the stable 0.3.2 release.

[Build the preview](docs/build-and-release.md#build-a-development-signed-preview) · [Use the new workflows](docs/user-guide.md#set-up-an-addon-workspace) · [RC.4 installer and upgrade tests](docs/windows-0.4.0-rc.4-qualification.md)

## Get started

1. Download `Goblinator-Setup-0.3.2-x64.exe` and its `.sha256` file from the release. Compare the setup file's SHA-256 with the published digest, then run setup and launch **Goblinator** from Start.
2. From **Projects**, create a starter addon, open an addon folder, or open a saved workspace. To try the bundled example, copy `resources\app.asar.unpacked\fixture\StudioFixture` from the Goblinator install directory to your workspace and open the copy.
3. Open `StudioFixture.xml` from Explorer. Use **Live View** to select and move its frame. Use **Ctrl+Z** in the editor to undo the layout change, then try **Run Lua preview**.

[Installation, upgrades, and the bundled sample](https://github.com/scarecr0w12/Goblinator/wiki/Getting-started)

## What you can do

| Workflow | Details |
| --- | --- |
| Manage projects | Create a target-specific Lua, FrameXML, and TOC starter, reopen recent addons, or use a workspace with several addon folders. [Projects and workspaces](https://github.com/scarecr0w12/Goblinator/wiki/Projects-and-workspaces) |
| Design interfaces | Place controls, move anchors, inspect the widget outline, wire supported actions, and edit the underlying FrameXML. [Live View designer](https://github.com/scarecr0w12/Goblinator/wiki/FrameXML-designer) |
| Simulate addon behavior | Run supported Lua and FrameXML, interact with controls and slash commands, and inspect output and errors. [Lua preview](https://github.com/scarecr0w12/Goblinator/wiki/Lua-preview) |
| Review assistant changes | Connect a provider, choose bundled or custom guidance, and review new-addon drafts or diffs for existing files. [Assistant](https://github.com/scarecr0w12/Goblinator/wiki/Assistant) · [Proposals](https://github.com/scarecr0w12/Goblinator/wiki/Assistant-proposals) |
| Inspect client evidence | Search build-pinned declarations offline and compare symbols across WoW Forever, Retail, Mists Classic, Classic Era, and Burning Crusade Anniversary. [Clients and API reference](https://github.com/scarecr0w12/Goblinator/wiki/Client-profiles-and-API) |
| Use assistant tools | Select built-in tools for the next request, configure an external MCP server, or connect another MCP client to Goblinator's bundled reference server. [Tools and MCP](https://github.com/scarecr0w12/Goblinator/wiki/Tools-and-MCP) |

The Lua simulator implements a subset of World of Warcraft behavior. Verify compatibility in the intended client before distributing an addon.

## See Goblinator in action

### Move a FrameXML frame and undo the edit

![Full-screen GIF showing the StudioFixture frame move in Live View, its XML anchor update, and Undo restoring its position](docs/wiki/media/move-frame.gif)

### Review an assistant proposal and run Lua preview

![Full-screen GIF showing a QuestNotes proposal, its Lua preview, and the tap counter updating after a click](docs/wiki/media/review-proposal.gif)

## Run from source

Use Node.js 24.15 or later in the 24.x line, npm, and the Windows C++ and Python prerequisites in the [build guide](docs/build-and-release.md).

```powershell
git clone https://github.com/scarecr0w12/Goblinator.git
Set-Location Goblinator/spikes/theia-desktop
npm ci
npm run build
npm start -- fixture/StudioFixture
```

Goblinator uses Electron and Eclipse Theia for the desktop shell, Monaco for editing, and Fengari for Lua simulation. The desktop workbench lives in [spikes/theia-desktop](spikes/theia-desktop), with the [sample addon](spikes/theia-desktop/fixture/StudioFixture) and [automated tests](spikes/theia-desktop/tests).

The [development roadmap](docs/development-roadmap.md) tracks the next release. The development build links selected-build load errors to source and lets authors open a simulated button’s Lua handler, edit it, and rerun the preview.

[User guide](docs/user-guide.md) · [Assistant research and tool inventory](docs/assistant-research.md) · [Contributing and triage](CONTRIBUTING.md) · [Development](docs/development.md) · [Build and release](docs/build-and-release.md) · [Artwork and font credits](spikes/theia-desktop/preview/assets/README.md) · [Bundled API data license](spikes/theia-desktop/preview/api-data/WoWAddonAPIAgents-LICENSE.txt)
