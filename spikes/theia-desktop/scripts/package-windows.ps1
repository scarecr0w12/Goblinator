param([switch] $PortableOnly)

$ErrorActionPreference = 'Stop'
$desktopRoot = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $desktopRoot
try {
    $manifest = Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json
    $output = Join-Path $desktopRoot "dist/windows-$($manifest.version)"
    $portable = Join-Path $output 'Goblinator-win32-x64'
    $setup = Join-Path $output "Goblinator-Setup-$($manifest.version)-x64.exe"

    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'The Goblinator desktop build failed.' }

    $icon = 'preview/assets/goblinator.ico'
    $ignored = '^/(dist|data|installer|src-gen|\.browser_modules|esbuild\.mjs|gen-esbuild\..*|scripts|smoke\.cjs|tests)(/|$)'
    & npx.cmd --yes '@electron/packager@20.3.1' . Goblinator --platform=win32 --arch=x64 `
        "--electron-version=$($manifest.devDependencies.electron)" "--out=$output" --overwrite `
        '--asar.unpack=**/*.{node,dll,exe}' '--asar.unpackDir=fixture' `
        "--icon=$icon" ('"--ignore={0}"' -f $ignored)
    if ($LASTEXITCODE -ne 0) { throw 'Windows portable packaging failed.' }

    if ($PortableOnly) {
        Write-Output (Join-Path $portable 'Goblinator.exe')
        return
    }

    & npx.cmd --yes 'electron-builder@26.18.0' --config installer/electron-builder.yml `
        "--config.directories.output=$output" --prepackaged $portable --win nsis --x64 --publish never
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $setup -PathType Leaf)) {
        throw 'The Windows installer build failed.'
    }

    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    $stream = [System.IO.File]::OpenRead($setup)
    try {
        $hash = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
    } finally {
        $stream.Dispose()
        $algorithm.Dispose()
    }
    "$hash  $(Split-Path -Leaf $setup)" | Set-Content -Encoding ASCII -LiteralPath "$setup.sha256"
    Write-Output $setup
} finally {
    Pop-Location
}
