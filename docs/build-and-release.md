# Build and release Goblinator

## Windows prerequisites

- Windows x64 and Node.js 24.15 or later in the 24.x line, with npm.
- A `node-gyp` compatible Python and the Visual Studio **Desktop development with C++** workload. The 0.1.0 build used Visual Studio 18 Community and Python 3.13.
- Network access for the initial npm dependency and Electron downloads.

From the repository root, use PowerShell to install and build the desktop app:

```powershell
Set-Location spikes/theia-desktop
npm ci
npm test
npm run build
npm start -- fixture/StudioFixture
```

`npm ci` uses the committed lockfile, including the local `preview` and `compat/glob-callbacks` packages. `npm run build` rebuilds Electron native dependencies and generates the Theia bundles. Run the remaining commands in this guide from `spikes/theia-desktop`.

The desktop manifest pins a `node-gyp` revision with the `tar` 8 download-stream fix. The lockfile verifies the source archive's integrity. Replace the revision pin when a published `node-gyp` release includes that fix and passes the Windows build with a fresh Electron header cache. [Upstream node-gyp patch](https://github.com/nodejs/node-gyp/pull/3396)

The `glob@<9` override routes legacy Theia dependencies to a local adapter. The adapter delegates matching to `glob` 14.0.6 and retains the callback, synchronous, and Windows path behavior those callers use. When updating Theia, check localization extraction and the Windows Recycle Bin workflow alongside the packaged smoke test. [Glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)

## Verify the desktop workflows

Close the development app before running the smoke test. It launches Goblinator with a disposable Restricted Mode profile, a copied fixture, and a local mock model endpoint. It checks project selection, visual editing and previews, proposal review, the Assistant Settings pages, built-in skill selection, offline API comparison and guide search, scoped MCP calls, and chat recovery after restart.

```powershell
npm run smoke
```

Node tests also exercise the source parsers, addon creation and edit validation, provider and MCP protocols, local stores, and the Lua runtime. Mock-provider and simulator checks cover desktop behavior. Hosted model availability and game-client behavior require separate checks.

## Package Windows x64

From `spikes/theia-desktop`, run:

```powershell
npm run package:windows
```

The script builds the workbench, packages it with Electron Packager, and passes the portable app to electron-builder's NSIS target. The app archive keeps deeply nested dependency paths out of the Windows install tree. Native binaries and the editable sample stay outside the archive. The version and Electron runtime come from `package.json`. Packaging tools and their binaries download on first use. The same version's build outputs under `dist/windows-<version>/` are replaced when you rebuild. [electron-builder NSIS documentation](https://www.electron.build/nsis/)

| Output | Use |
| --- | --- |
| `Goblinator-Setup-<version>-x64.exe` | Guided setup with a choice of installation directory and a Start menu shortcut. |
| `Goblinator-Setup-<version>-x64.exe.sha256` | Verify the setup executable against `Get-FileHash -Algorithm SHA256`. |
| `Goblinator-win32-x64/` | Portable app. Keep the whole folder together. |

Use `npm run package:windows -- -PortableOnly` when you only need the portable build. The default local build is unsigned. Installers use the stable Goblinator Windows app identity for future upgrades, and installation keeps the existing Theia profile path.

Run the smoke suite against the packaged executable and connect an MCP client using the packaged stdio configuration. List the five reference tools and call `wow_target_profiles` to confirm that the catalogs are accessible inside the app archive. [Packaged MCP configuration](assistant-research.md#connect-the-bundled-mcp-server)

```powershell
npm run smoke -- 'dist/windows-0.4.0-rc.3/desktop.png' 'dist/windows-0.4.0-rc.3/Goblinator-win32-x64/Goblinator.exe'
```

## Build a development-signed preview

From the desktop package directory, use the Windows SDK signing tools and PowerShell certificate provider:

```powershell
npm run package:windows -- -DevelopmentSign
```

The command creates a short-lived, non-exportable code-signing key in the current user's personal store. It signs the desktop executable, bundled uninstaller and installer with SHA-256, exports the public certificate beside the installer, and removes the private key at the end of the build. Each run creates a new identity. The development signature has no timestamp or public trust chain. Windows can display an unknown-publisher warning. Compare the SHA-256 checksum and verify with the supplied certificate when testing.

## Verify setup and removal

1. Run setup as your Windows user and choose an installation folder. Launch Goblinator using the new Start menu shortcut.
2. Open the installed sample from `resources/app.asar.unpacked/fixture/StudioFixture`. Check the Goblinator icon and Live View's workshop art.
3. Close the app, then run the desktop smoke suite against the installed executable with `npm run smoke -- '<screenshot path>' '<install folder>\Goblinator.exe'`.
4. Uninstall Goblinator in **Settings → Apps → Installed apps**. The installed application and shortcut should be gone. Your workbench profile and addon workspaces are kept.

## Version a snapshot

1. Record user-facing changes in `CHANGELOG.md` under **Unreleased** as they land.
2. For a snapshot, align the version in the desktop manifest, the preview manifest, and their entries in `package-lock.json`. Add the version section to the changelog.
3. Verify the source and Windows package using the commands above. Record the checks and their scope with the snapshot.
4. Use an annotated `vMAJOR.MINOR.PATCH` tag on the verified commit. Keep local `dist/` files out of Git.
5. Update the GitHub wiki's download links and changed features. The wiki has its own Git checkout at `https://github.com/scarecr0w12/Goblinator.wiki.git`. Screenshots referenced by the wiki live under `docs/wiki/media/` in the main repository.
6. Attach the Windows installer and checksum to the GitHub release. Verify that the annotated tag resolves to the intended source commit and that the downloaded setup matches the published checksum.

Goblinator is in SemVer's `0.y.z` development phase. Use patch increments for fixes and minor increments for feature snapshots. Document any compatibility changes that require user action.
