# Build and release Goblinator

## Windows prerequisites

- Windows x64 and Node.js 24 with npm.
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

`npm ci` uses the committed lockfile, including the local `preview` package. `npm run build` rebuilds Electron native dependencies and generates the Theia bundles. Run the remaining commands in this guide from `spikes/theia-desktop`.

## Verify the desktop workflows

Close the development app before running the smoke test. It launches Goblinator with a disposable Restricted Mode profile, a copied fixture, and a local mock model endpoint. It checks visual editing, target selection, both previews, addon proposal review and approval, offline API lookup, scoped tool use, streaming, and chat recovery after restart.

```powershell
npm run smoke
```

Node tests also exercise the source parsers, addon creation and edit validation, provider and MCP protocols, local stores, and the Lua runtime. Mock-provider and simulator checks cover desktop behavior. Hosted model availability and game-client behavior require separate checks.

## Package the Windows x64 build

After `npm run build`, choose a clean output directory. The version and Electron runtime below come from the desktop manifest.

```powershell
$package = Get-Content package.json -Raw | ConvertFrom-Json
$output = "dist/$($package.version)"
npx --yes @electron/packager@20.3.1 . Goblinator --platform=win32 --arch=x64 "--electron-version=$($package.devDependencies.electron)" "--out=$output" --no-asar '--icon=preview/assets/addon-studio.ico' '--ignore=^/(dist|src-gen|\.browser_modules|esbuild\.mjs|gen-esbuild\..*|smoke\.cjs|tests)(/|$)'
$app = Resolve-Path "$output/Goblinator-win32-x64/Goblinator.exe"
npm run smoke -- "$output/goblinator-smoke.png" $app
```

Run `Goblinator.exe` from the resulting directory. Distribute the entire `Goblinator-win32-x64` folder if sharing the portable build. It includes the application, runtime, and sample addon. The packaging command produces an unsigned portable build.

## Version a snapshot

1. Record user-facing changes in `CHANGELOG.md` under **Unreleased** as they land.
2. For a snapshot, align the version in the desktop manifest, the preview manifest, and their entries in `package-lock.json`. Add the version section to the changelog.
3. Verify the source and Windows package using the commands above. Record the checks and their scope with the snapshot.
4. Use an annotated `vMAJOR.MINOR.PATCH` tag on the verified commit. Keep local `dist/` files out of Git.

Goblinator is in SemVer's `0.y.z` development phase. Use patch increments for fixes and minor increments for feature snapshots. Document any compatibility changes that require user action.
