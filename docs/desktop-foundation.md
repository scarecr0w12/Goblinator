# Addon Studio desktop foundation

**Use Eclipse Theia on Electron for the standalone Windows IDE.** Compose a branded application from pinned Theia packages. Add the WoW designer as a compile-time Theia extension. Keep FrameXML parsing, build profiles and the runtime-preview protocol usable outside Theia so they can be tested independently. [Theia application composition](https://theia-ide.org/docs/composing_applications/) · [Theia extensions](https://theia-ide.org/docs/extensions/)

| Option | What it supplies | Decision |
| --- | --- | --- |
| Theia on Electron | Monaco, editor models and undo, workspaces, preferences, dockable native widgets and an optional VS Code-compatible extension host | Selected. The native widget and editor-buffer connection worked in a separately packaged Windows executable. Add the workbench packages we need as the IDE grows. [Theia widgets](https://theia-ide.org/docs/widgets/) · [Theia extensions](https://theia-ide.org/docs/extensions/) |
| Code - OSS distribution | Editor workbench and a broad extension API | Fallback if an essential extension is incompatible with Theia. A shipped distribution needs upstream maintenance and an extension registry arrangement. Product changes beyond the public extension API can require workbench patches. [Code - OSS distribution differences](https://github.com/microsoft/vscode/wiki/Differences-between-the-repository-and-Visual-Studio-Code) · [VSCodium extension distribution](https://github.com/VSCodium/vscodium/blob/master/docs/extensions.md) |
| Electron or Tauri with Monaco | Control over packaging and the whole workbench layout | An option for a smaller visual editor. A broad IDE would need additional workspace, docking, project navigation, language server and source control integration. Monaco supplies the editor component. [Monaco](https://github.com/microsoft/monaco-editor) · [Tauri process model](https://v2.tauri.app/concept/process-model/) |
| Archived AddOn Studio | Historical FrameXML designer and legacy project format | Use its samples to assess import compatibility. Its WinForms and Visual Studio dependencies add migration work to current cross-client tooling. [Archived source](https://github.com/FallenWorlds/AddOn-Studio-for-World-of-Warcraft-2.0/releases/tag/2.0) |

## Windows proof

On November 30, 2026, I built Theia **1.77.0** with Electron **44.9.1**, then packaged and launched the **Windows x64** executable. The automated check opened the test addon from the project explorer in Restricted Mode, displayed its 220 × 112 frame in a native docked panel, edited the XML width to 248 in the unsaved Monaco buffer, and observed the preview update. Undo returned the preview to 220 × 112. The fixture on disk was identical throughout. The build and packaging commands are in the [prototype README](../spikes/theia-desktop/README.md). [Theia release](https://github.com/eclipse-theia/theia/releases/tag/v1.77.0) · [Pinned editor API](https://github.com/eclipse-theia/theia/blob/v1.77.0/packages/editor/src/browser/editor.ts) · [Electron Packager](https://github.com/electron/packager)

The test used a development bundle in an unsigned, unpacked app directory. The packaged directory measured **764 MiB**. Measure the footprint of a release build before distribution. The prototype implements a design preview for one top-level FrameXML frame and its literal size. FrameXML layout fidelity, visual write-back, LuaLS, WoW runtime rendering, asset resolution, distribution signing, and macOS or Linux builds remain unverified.

## First standalone development slice

1. Open an ordinary addon folder and resolve TOC, Lua and XML against the selected client profile. Add FrameXML syntax and diagnostics and qualify LuaLS in the packaged app. Test Retail, Forever and the Classic profiles from the [WoW research](research.md).
2. Expand the docked preview into a designer for nested frames, anchors, scale and the first style properties. A visual edit should produce a small source-range change that shares the editor's regular undo history.
3. Connect a separately managed simulator process and verify one Lua-driven panel state on Windows. Show the selected game build and simulator build and use synthetic data in an isolated worker.
