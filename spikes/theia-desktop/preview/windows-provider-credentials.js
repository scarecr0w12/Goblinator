const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

// This runs in the desktop backend, which is a separate process from Electron's main process.
// Only the fixed script travels in the command line. The data is passed over private pipes.
function protect(data, operation) {
    if (process.platform !== 'win32' || !process.env.SystemRoot) throw new Error('Windows encryption is unavailable.');
    const executable = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = `
        $ErrorActionPreference = 'Stop'
        Add-Type -AssemblyName System.Security
        $data = [Convert]::FromBase64String([Console]::In.ReadToEnd())
        $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
        $output = [Security.Cryptography.ProtectedData]::${operation}($data, $null, $scope)
        [Console]::Write([Convert]::ToBase64String($output))
    `;
    return new Promise((resolve, reject) => {
        const child = execFile(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
            { windowsHide: true, timeout: 10000, maxBuffer: 32768 }, (error, stdout) => {
                if (error || !stdout) reject(new Error('Windows could not protect the provider credential.'));
                else resolve(Buffer.from(stdout, 'base64'));
            });
        child.stdin.on('error', () => {});
        child.stdin.end(data.toString('base64'));
    });
}

class WindowsProviderCredentials {
    constructor(profileFile) {
        this.profileFile = profileFile;
    }

    async location(account) {
        return path.join(path.dirname(await this.profileFile()), 'goblinator-provider-keys', account + '.dpapi');
    }

    async read(account) {
        const file = await this.location(account);
        let encrypted;
        try {
            if ((await fs.stat(file)).size > 8192) throw new Error('The encrypted provider credential is invalid.');
            encrypted = await fs.readFile(file);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return undefined;
        }
        return (await protect(encrypted, 'Unprotect')).toString('utf8');
    }

    async write(account, value) {
        const file = await this.location(account);
        const encrypted = await protect(Buffer.from(value, 'utf8'), 'Protect');
        const temp = file + '.' + randomUUID() + '.tmp';
        await fs.mkdir(path.dirname(file), { recursive: true });
        try {
            await fs.writeFile(temp, encrypted, { flag: 'wx', mode: 0o600, flush: true });
            await fs.rename(temp, file);
        } catch (error) {
            await fs.unlink(temp).catch(() => {});
            throw error;
        }
    }

    async remove(account) {
        const file = await this.location(account);
        await fs.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
}

module.exports = { WindowsProviderCredentials };
