const { readFileSync } = require('node:fs');
const { installCodecs } = require('./lua-preview-codecs');
const { join } = require('node:path');
const { lua, lauxlib, lualib, to_luastring } = require('fengari');
const { readFrameXml } = require('./framexml');

const runtime = readFileSync(join(__dirname, 'wow-preview-runtime.lua'), 'utf8');
const environment = readFileSync(join(__dirname, 'wow-preview-environment.lua'), 'utf8');
const instructionLimit = 3000000;
const libraryNames = ['base', 'table', 'string', 'math', 'utf8', 'coroutine'];

function push(state, value) {
    if (typeof value === 'string') lua.lua_pushstring(state, to_luastring(value));
    else if (typeof value === 'number') lua.lua_pushnumber(state, value);
    else if (typeof value === 'boolean') lua.lua_pushboolean(state, value);
    else if (Buffer.isBuffer(value)) lua.lua_pushstring(state, value);
    else if (value instanceof Map) {
        lua.lua_newtable(state);
        for (const [key, entry] of value) {
            if (typeof key !== 'string' && typeof key !== 'number') continue;
            push(state, key);
            push(state, entry);
            lua.lua_settable(state, -3);
        }
    } else if (value && typeof value === 'object') {
        lua.lua_newtable(state);
        for (const [field, entry] of Object.entries(value)) {
            push(state, entry);
            if (Array.isArray(value)) lua.lua_rawseti(state, -2, Number(field) + 1);
            else lua.lua_setfield(state, -2, to_luastring(field));
        }
    } else lua.lua_pushnil(state);
}

function stringAt(state, index) {
    const value = lua.lua_tolstring(state, index);
    return value ? Buffer.from(value).toString('utf8') : '';
}

function read(state, index, depth = 0) {
    if (depth > 7) throw new Error('Invalid Lua preview response.');
    switch (lua.lua_type(state, index)) {
        case lua.LUA_TSTRING: return stringAt(state, index);
        case lua.LUA_TNUMBER: return lua.lua_tonumber(state, index);
        case lua.LUA_TBOOLEAN: return lua.lua_toboolean(state, index);
        case lua.LUA_TTABLE: {
            const table = lua.lua_absindex(state, index);
            if (lua.lua_rawlen(state, table)) {
                const values = [];
                for (let i = 1; i <= lua.lua_rawlen(state, table); i++) {
                    lua.lua_rawgeti(state, table, i);
                    values.push(read(state, -1, depth + 1));
                    lua.lua_pop(state, 1);
                }
                return values;
            }
            const values = Object.create(null);
            lua.lua_pushnil(state);
            while (lua.lua_next(state, table)) {
                const key = stringAt(state, -2);
                values[key] = read(state, -1, depth + 1);
                lua.lua_pop(state, 1);
            }
            return values;
        }
    }
}

function descriptor(frame, source) {
    const { node, anchor } = frame;
    const scripts = node.children.find(child => child.type === 'Scripts')?.children ?? [];
    return {
        kind: frame.type, name: frame.globalName, key: node.attrs.parentKey, template: node.attrs.inherits,
        text: frame.label ?? (frame.type === 'Frame' ? frame.displayName : undefined), hidden: frame.initiallyHidden,
        mixin: node.attrs.mixin, width: frame.width, height: frame.height, point: anchor.point,
        relative: anchor.values?.attrs.relativeTo?.replace(/^\$parent$/, '') ||
            node.children.find(child => child.type === 'Anchors')?.children[0]?.attrs.relativeTo,
        relativePoint: anchor.relativePoint, x: anchor.x, y: anchor.y,
        scripts: scripts.filter(entry => entry.type.startsWith('On') || entry.type.endsWith('Click')).map(entry => {
            const body = source.slice(entry.end, entry.closeStart ?? entry.end).trim();
            return {
                event: entry.type, name: entry.attrs.function, method: entry.attrs.method,
                line: entry.line,
                code: body ? body.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1') : undefined,
            };
        }),
        children: frame.children.map(nested => descriptor(nested, source)),
    };
}

class LuaPreviewVm {
    constructor() {
        this.state = lauxlib.luaL_newstate();
        const L = this.state;
        for (const name of libraryNames) {
            lauxlib.luaL_requiref(L, to_luastring(name === 'base' ? '_G' : name), lualib['luaopen_' + name], 1);
            lua.lua_pop(L, 1);
        }
        const status = lauxlib.luaL_loadbufferx(L, to_luastring(runtime), null, to_luastring('@StudioPreview'), to_luastring('t'));
        this.check(status);
        // Source coordinates stay private to the runtime. Addons have no debug library.
        lua.lua_pushcfunction(L, state => {
            if (!lua.lua_isfunction(state, 1)) return 0;
            const info = new lua.lua_Debug();
            lua.lua_pushvalue(state, 1);
            lua.lua_getinfo(state, to_luastring('>S'), info);
            if (info.linedefined < 1 || !info.source || info.source[0] !== 64) return 0;
            push(state, { key: Buffer.from(info.source.subarray(1)).toString('utf8'), line: info.linedefined });
            return 1;
        });
        this.check(lua.lua_pcall(L, 1, 1, 0));
        this.api = lauxlib.luaL_ref(L, lua.LUA_REGISTRYINDEX);
        lua.lua_sethook(L, state => {
            this.instructions += 1000;
            if (this.instructions > instructionLimit) {
                this.exhausted = true;
                lauxlib.luaL_error(state, to_luastring('Lua preview exceeded its instruction budget.'));
            }
        }, lua.LUA_MASKCOUNT, 1000);
    }

    check(status) {
        if (status === lua.LUA_OK) return;
        const message = stringAt(this.state, -1).slice(0, 550);
        lua.lua_pop(this.state, 1);
        throw new Error(message || 'Lua preview stopped.');
    }

    run(method, ...args) {
        const L = this.state;
        this.instructions = 0;
        this.exhausted = false;
        lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, this.api);
        lua.lua_getfield(L, -1, to_luastring(method));
        lua.lua_remove(L, -2);
        for (const value of args) push(L, value);
        this.check(lua.lua_pcall(L, args.length, 1, 0));
        if (this.exhausted) {
            lua.lua_pop(L, 1);
            throw new Error('Lua preview exceeded its instruction budget.');
        }
        const result = read(L, -1);
        lua.lua_pop(L, 1);
        return result;
    }

    start(request) {
        const { addon, target, files, scenario } = request;
        const [major, minor, patch, build] = target.build.split('.');
        const project = { retail: 1, forever: 18, era: 2, anniversary: 5, mists: 19 }[target.id];
        this.run('configure', [major, minor, patch].join('.'), build, target.interface, project);
        const manifests = new Map((request.manifests ?? []).map(entry => [entry.name.toLowerCase(), entry.metadata ?? {}]));
        const L = this.state;
        lua.lua_pushcfunction(L, state => {
            const fields = manifests.get(stringAt(state, 1).toLowerCase());
            const key = stringAt(state, 2).toLowerCase();
            push(state, fields && Object.hasOwn(fields, key) ? fields[key] : undefined);
            return 1;
        });
        lua.lua_setglobal(L, to_luastring('StudioReadMetadata'));
        installCodecs(L, push);
        this.run('environment', environment, scenario);
        for (const manifest of request.manifests ?? []) this.run('manifest', manifest.name);
        const messages = [...(request.messages || [])];
        let loading;
        for (const file of files) {
            const name = file.addon ?? addon;
            if (loading !== name) {
                if (loading) this.run('loaded', loading);
                loading = name;
                this.run('declare', name);
            }
            if (/\.lua$/i.test(file.path)) {
                this.run('source', name, file.path, file.content.replace(/^\uFEFF/, ''));
                continue;
            }
            const model = readFrameXml(file.content);
            if (!model.root) messages.push(file.path + ' · ' + model.message);
            else {
                if (model.omitted) messages.push(file.path + ' · ' + model.omitted + ' XML widgets have no literal size.');
                this.run('xml', model.frames.map(frame => descriptor(frame, file.content)), name + '/' + file.path);
            }
        }
        if (loading) this.run('loaded', loading);
        this.run('finish');
        for (let frame = 0; frame < 300; frame++) this.run('advance', 1 / 60);
        this.messages = messages;
        return this.snapshot();
    }

    interact(event) {
        this.run('interact', event.id, event.kind, event.value);
        for (let frame = 0; frame < 12; frame++) this.run('advance', 1 / 60);
        return this.snapshot();
    }

    snapshot() {
        const result = this.run('snapshot');
        return {
            widgets: Array.isArray(result.widgets) ? result.widgets : [],
            loadError: result.loadError,
            messages: [...(this.messages ?? []), ...(Array.isArray(result.messages) ? result.messages : [])].slice(-18),
        };
    }
}

module.exports = { LuaPreviewVm };
