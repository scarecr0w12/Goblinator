param([switch] $PortableOnly, [switch] $DevelopmentSign)

$ErrorActionPreference = 'Stop'
$desktopRoot = Split-Path -Parent $PSScriptRoot
$cert = $null
$previousOffline = $env:ELECTRON_BUILDER_OFFLINE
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

    $signOptions = @()
    if ($DevelopmentSign) {
        $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
        $tool = Get-ChildItem -Path "$kits\*\x64\signtool.exe" | Sort-Object FullName -Descending | Select-Object -First 1
        if (!$tool) { throw 'Install the Windows SDK signing tools.' }
        $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=Goblinator Development Preview' `
            -CertStoreLocation Cert:\CurrentUser\My -KeyExportPolicy NonExportable -HashAlgorithm SHA256 -NotAfter (Get-Date).AddMonths(3)
        $null = Export-Certificate -Cert $cert -FilePath (Join-Path $output 'Goblinator-Development-Preview.cer')
        $appExe = Join-Path $portable 'Goblinator.exe'
        & $tool.FullName sign /fd SHA256 /s My /sha1 $cert.Thumbprint $appExe
        if ($LASTEXITCODE -ne 0) { throw 'Signing the portable executable failed.' }
        $env:ELECTRON_BUILDER_OFFLINE = 'true'
        $signOptions = @("--config.win.signtoolOptions.certificateSha1=$($cert.Thumbprint)", '--config.win.forceCodeSigning=true')
    }
    if ($PortableOnly) {
        Write-Output (Join-Path $portable 'Goblinator.exe')
        return
    }

    & npx.cmd --yes 'electron-builder@26.18.0' --config installer/electron-builder.yml `
        @signOptions "--config.directories.output=$output" --prepackaged $portable --win nsis --x64 --publish never
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $setup -PathType Leaf)) {
        throw 'The Windows installer build failed.'
    }

    if ($DevelopmentSign -and (Get-AuthenticodeSignature -FilePath $setup).SignerCertificate.Thumbprint -ne $cert.Thumbprint) {
        throw 'The installer does not carry the expected preview signature.'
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
    $env:ELECTRON_BUILDER_OFFLINE = $previousOffline
    if ($cert) { Remove-Item -LiteralPath ("Cert:\CurrentUser\My\" + $cert.Thumbprint) -DeleteKey }
    Pop-Location
}
