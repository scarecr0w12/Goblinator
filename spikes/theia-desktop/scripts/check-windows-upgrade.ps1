param(
    [Parameter(Mandatory)] [string] $BaselineInstaller,
    [Parameter(Mandatory)] [string] $CandidateInstaller,
    [Parameter(Mandatory)] [string] $BaselineVersion
)

$ErrorActionPreference = 'Stop'
$desktop = Split-Path -Parent $PSScriptRoot
$candidateVersion = (Get-Content -Raw -LiteralPath (Join-Path $desktop 'package.json') | ConvertFrom-Json).version
function Find-Install {
    foreach ($root in 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall','HKCU:/Software/WOW6432Node/Microsoft/Windows/CurrentVersion/Uninstall') {
        Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object DisplayName -eq 'Goblinator'
    }
}
function Run-Setup($file, $arguments) {
    $result = Start-Process -FilePath $file -ArgumentList $arguments -Wait -PassThru -WindowStyle Hidden
    if ($result.ExitCode -ne 0) { throw "Setup returned $($result.ExitCode) for $file" }
}
function Assert-Install($version, $installer) {
    $entries = @(Find-Install)
    if ($entries.Count -ne 1 -or $entries[0].DisplayVersion -ne $version) { throw "Incorrect Installed Apps entry for $version" }
    if ((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -ne $version) { throw "Incorrect desktop version at $exe" }
    $destination = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath
    if ($destination -ne $exe) { throw "Start menu shortcut points to $destination" }
    $signer = (Get-AuthenticodeSignature -LiteralPath $installer).SignerCertificate
    if (!$signer) { throw 'Setup is missing its development signer.' }
    foreach ($file in $exe,$uninstaller) {
        if ((Get-AuthenticodeSignature -LiteralPath $file).SignerCertificate.Thumbprint -ne $signer.Thumbprint) { throw "Unexpected signer on $file" }
    }
    Write-Output "Installed $version in $install with matching desktop and uninstaller signatures."
}

$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Goblinator.lnk'
if ((Find-Install) -or (Test-Path -LiteralPath $shortcut)) { throw 'Run in a disposable Windows account with no Goblinator installation.' }
$work = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('goblinator-upgrade-' + [guid]::NewGuid()))).FullName
$install = Join-Path $work 'Installed Goblinator'
$exe = Join-Path $install 'Goblinator.exe'
$uninstaller = Join-Path $install 'Uninstall Goblinator.exe'
$config = New-Item -ItemType Directory -Path (Join-Path $work 'config')
$settings = Join-Path $config.FullName 'settings.json'
Set-Content $settings '{"files.autoSave":"off","editor.fontSize":19,"security.workspace.trust.startupPrompt":"never"}'
$workspace = Join-Path $work 'Upgrade.code-workspace'
Set-Content $workspace '{"folders":[{"path":"StudioFixture"},{"path":"Companion"}]}'
$companion = New-Item -ItemType Directory -Path (Join-Path $work 'Companion')
Set-Content (Join-Path $companion.FullName 'Companion.toc') "## Interface: 120107`nMain.lua"
Set-Content (Join-Path $companion.FullName 'Main.lua') 'print("upgrade retention")'

Run-Setup $BaselineInstaller "/S /currentuser /D=$install"
Assert-Install $BaselineVersion $BaselineInstaller
Copy-Item -LiteralPath (Join-Path $install 'resources/app.asar.unpacked/fixture/StudioFixture') -Destination $work -Recurse
$check = Join-Path $PSScriptRoot 'check-upgrade-workspace.cjs'
& node $check $exe $work before
if ($LASTEXITCODE) { throw 'The baseline desktop check failed.' }
$files = @($settings,$workspace) + @((Get-ChildItem (Join-Path $work 'StudioFixture'),$companion.FullName -Recurse -File).FullName)
$hashes = @{}
foreach ($file in $files) { $hashes[$file] = (Get-FileHash -LiteralPath $file).Hash }

Run-Setup $CandidateInstaller '/S /currentuser'
Assert-Install $candidateVersion $CandidateInstaller
foreach ($file in $files) { if ((Get-FileHash -LiteralPath $file).Hash -ne $hashes[$file]) { throw "Upgrade changed $file" } }
& node $check $exe $work after
if ($LASTEXITCODE) { throw 'The upgraded desktop check failed.' }
Run-Setup $uninstaller '/S /currentuser'
for ($i = 0; $i -lt 30 -and (Test-Path -LiteralPath $exe); $i++) { Start-Sleep -Seconds 1 }
if ((Find-Install) -or (Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $shortcut)) { throw 'Uninstall left an app registration, executable or shortcut.' }
foreach ($file in $files) { if ((Get-FileHash -LiteralPath $file).Hash -ne $hashes[$file]) { throw "Uninstall changed $file" } }
Write-Output "PASS $BaselineVersion to $candidateVersion. Verified registration, shortcut, settings and $($files.Count - 2) addon files, reopened both workspace roots, then uninstalled."
