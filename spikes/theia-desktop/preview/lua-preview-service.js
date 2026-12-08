const { fork } = require('node:child_process');
const { createRequire } = require('node:module');
const { targets } = require('./toc');
const { sourcePath } = require('./addon-edits');
const { sourceEvidence } = require('./wow-api');

const worker = () => createRequire(__filename).resolve('addon-studio-preview/lua-preview-worker.js');
const { maxFiles, maxSource, maxTotal, maxWidgets } = require('./lua-preview-limits');

function sessionKey(slot, token) {
    if (!['live', 'proposal'].includes(slot) || typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) {
        throw new Error('Invalid Lua preview session.');
    }
}

function sourceBundle(request) {
    const target = targets.find(target => target.id === request?.targetId);
    if (!target || typeof request.addon !== 'string' || !request.addon.trim() || request.addon.length > 120 ||
        !Array.isArray(request.files) || !request.files.length || request.files.length > maxFiles) {
        throw new Error('Open an addon with Lua or FrameXML source before running the preview.');
    }
    let length = 0;
    const files = request.files.map(file => {
        if (!file || !sourcePath(file.path) || typeof file.content !== 'string' || file.content.length > maxSource ||
            file.content.includes('\0') || !file.content.isWellFormed()) {
            throw new Error('A preview source is invalid or larger than 3 million characters.');
        }
        length += file.content.length;
        if (file.addon !== undefined && (typeof file.addon !== 'string' || !file.addon.trim() || file.addon.length > 120)) {
            throw new Error('Invalid addon name in the Lua preview sources.');
        }
        return { addon: file.addon, path: file.path, content: file.content };
    });
    if (length > maxTotal) throw new Error('This addon exceeds the Lua preview source limit of 24 million characters.');
    const messages = Array.isArray(request.messages) ? request.messages.filter(message => typeof message === 'string')
        .slice(0, 12).map(message => message.slice(0, 330)) : [];
    const manifests = Array.isArray(request.manifests) ? request.manifests.slice(0, 32)
        .filter(entry => typeof entry?.name === 'string' && entry.name.length <= 120)
        .map(entry => ({ name: entry.name, metadata: Object.fromEntries(Object.entries(entry.metadata ?? {}).filter(([key, value]) => {
                if (key.length >= 100 || typeof value !== 'string' || value.length > 65536) return false;
                length += key.length + value.length;
                if (length > maxTotal * 2) throw new Error('Lua preview manifest data exceeds the size limit.');
                return true;
            })) })) : [];
    return { addon: request.addon, target, files, messages, manifests, scenario: request.scenario === 'guild' ? 'guild' : 'solo' };
}

class LuaPreviewSession {
    constructor() {
        this.child = fork(worker(), [], {
            silent: true, windowsHide: true, execArgv: ['--max-old-space-size=384', '--stack-size=768'],
            env: { ELECTRON_RUN_AS_NODE: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) },
        });
        this.child.stdout.resume();
        this.child.stderr.resume();
        this.child.on('error', () => this.dispose('The Lua preview process could not start.'));
        this.child.on('exit', () => this.dispose('The Lua preview process stopped. Run it again to reset the session.'));
        this.child.on('message', message => {
            const job = this.pending;
            if (!job) return;
            this.pending = undefined;
            clearTimeout(job.timer);
            if (message.error) {
                job.reject(new Error(message.error));
                this.dispose();
            } else {
                this.idle = setTimeout(() => this.dispose(), 5 * 60 * 1000);
                this.idle.unref();
                job.resolve(message.result);
            }
        });
    }

    send(method, payload) {
        if (this.closed) throw new Error('The Lua preview stopped. Run it again to reset.');
        if (this.pending) throw new Error('The Lua preview is processing another action.');
        clearTimeout(this.idle);
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => this.dispose('Lua preview timed out. Run it again to reset.'), method === 'start' ? 35000 : 3500);
            this.pending = { timer, resolve, reject };
            this.child.send({ method, payload }, error => {
                if (error) this.dispose('The Lua preview process stopped.');
            });
        });
    }

    dispose(message = 'Lua preview stopped.') {
        if (this.closed) return;
        this.closed = true;
        clearTimeout(this.idle);
        if (this.pending) {
            clearTimeout(this.pending.timer);
            this.pending.reject(new Error(message));
            this.pending = undefined;
        }
        this.child.kill();
    }
}

class LuaPreviews {
    constructor() {
        this.sessions = new Map();
    }

    async start(slot, token, request) {
        sessionKey(slot, token);
        const source = sourceBundle(request);
        this.sessions.get(slot)?.session.dispose();
        const session = new LuaPreviewSession();
        this.sessions.set(slot, { token, session });
        try {
            const snapshot = await session.send('start', source);
            return { ...snapshot, apiEvidence: sourceEvidence(source.target.id, source.files) };
        } catch (error) {
            this.stop(slot, token);
            throw error;
        }
    }

    interact(slot, token, event) {
        sessionKey(slot, token);
        if (!event || !['click', 'text', 'enter', 'escape', 'value', 'command'].includes(event.kind) ||
            (event.kind !== 'command' && (!Number.isInteger(event.id) || event.id < 2 || event.id > maxWidgets)) ||
            (event.kind === 'command' && (typeof event.value !== 'string' || event.value.length > 200)) ||
            (event.kind === 'text' && (typeof event.value !== 'string' || event.value.length > 400)) ||
            (event.kind === 'value' && (typeof event.value !== 'number' || !Number.isFinite(event.value)))) {
            throw new Error('Invalid Lua preview interaction.');
        }
        const entry = this.sessions.get(slot);
        if (!entry || entry.token !== token) throw new Error('Run the Lua preview again to interact.');
        return entry.session.send('interact', { id: event.id, kind: event.kind, value: event.value });
    }

    stop(slot, token) {
        const entry = this.sessions.get(slot);
        if (entry?.token === token) {
            entry.session.dispose();
            this.sessions.delete(slot);
        }
    }

    dispose() {
        for (const entry of this.sessions.values()) entry.session.dispose();
        this.sessions.clear();
    }
}

module.exports = { LuaPreviews, sourceBundle };
