# Windows qualification for Goblinator 0.4.0-rc.4

The Windows x64 installer was built from `main` at `dd3c32736f08c3a0eb474faf8b8a6a8ad139abde`. The [GitHub prerelease](https://github.com/scarecr0w12/Goblinator/releases/tag/v0.4.0-rc.4) includes the installer, its SHA-256 checksum and the public development certificate.

## Upgrade and uninstall

A disposable Windows Server 2025 x64 runner used the original RC.3 installer and the RC.4 release installer. It verified both SHA-256 digests before running either installer. Setup and uninstall ran silently for the current user. Both versions of the installed desktop were exercised through their UI. [Windows upgrade run](https://github.com/scarecr0w12/Goblinator/actions/runs/47974152544)

| Check | Observed result |
| --- | --- |
| Install RC.3 | The Start shortcut pointed to the executable in a custom directory. The installed version and the application and uninstaller signers matched the installer. |
| Save a workspace | RC.3 opened a two-root workspace containing StudioFixture and Companion and saved the Retail target. |
| Upgrade in place | RC.4 reused the RC.3 directory without a destination override. Windows registered one Goblinator entry with the new version and retained the working shortcut. |
| Open RC.4 | With no workspace argument, RC.4 reopened the workspace from Recent projects and displayed both addon roots and the saved Retail target. |
| Retain files | Settings, the workspace definition and seven addon files were byte-identical after upgrade and after uninstall. |
| Uninstall | The installed executable, Start shortcut and Installed Apps entry were removed. |

## Package and application checks

- The locked desktop dependencies passed `npm audit` with zero reported vulnerabilities. All 73 automated tests passed.
- Authenticode signatures verified for setup, the embedded desktop executable and the embedded uninstaller using the release's public certificate. The embedded executable and `app.asar` matched the smoke-tested Windows package byte for byte.
- Packaged desktop smoke tests covered build-specific load errors and repair, jumping to a button handler and rerunning unsaved Lua, project creation and recent workspaces, and assistant chat persistence across restart.
- With a full Questie copy in Live View, `/questie` opened the settings. The Icons button linked to its Lua handler on line 166. Editing the callback and rerunning it produced the expected result in the offline simulator.

| Artifact | Value |
| --- | --- |
| RC.3 setup SHA-256 | `28e26589363ff4abfadc03b49b16588c7366860b40808e1980b46348dae23740` |
| RC.4 setup SHA-256 | `c2aa58b0f6e96c32527d0b3bb7ab0129ac48ce601dba544a207c36d4d034f4a0` |
| RC.4 certificate thumbprint | `5DF1B61CC0ABBA02EB5492BE69AAB96A1D602C37` |

The development certificate is self-signed. Windows can display an unknown-publisher warning. This run covers an unattended upgrade on Windows Server 2025. Interactive Windows 11 wizard testing remains a separate check.
