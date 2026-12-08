const { inflateSync, deflateSync } = require('node:zlib');
const { decodeFirstSync, encodeOne } = require('cbor');
const { lua, lauxlib, to_luastring } = require('fengari');

const maxBytes = 8 * 1024 * 1024;

function readValue(L, index, budget, depth = 0) {
    if (depth > 48 || --budget.entries < 0) throw new Error('Preview CBOR value exceeds the nesting or item limit');
    switch (lua.lua_type(L, index)) {
        case lua.LUA_TNIL: return null;
        case lua.LUA_TBOOLEAN: return lua.lua_toboolean(L, index);
        case lua.LUA_TNUMBER: return lua.lua_tonumber(L, index);
        case lua.LUA_TSTRING: {
            const bytes = lua.lua_tolstring(L, index);
            budget.bytes -= bytes.length;
            if (budget.bytes < 0) throw new Error('Preview CBOR value exceeds the size limit');
            const buffer = Buffer.from(bytes);
            const text = buffer.toString('utf8');
            return Buffer.from(text).equals(buffer) ? text : buffer;
        }
        case lua.LUA_TTABLE: {
            const table = lua.lua_absindex(L, index);
            const fields = new Map();
            lua.lua_pushnil(L);
            while (lua.lua_next(L, table)) {
                const key = readValue(L, -2, budget, depth + 1);
                if (typeof key !== 'string' && typeof key !== 'number') throw new Error('Unsupported CBOR table key');
                fields.set(key, readValue(L, -1, budget, depth + 1));
                lua.lua_pop(L, 1);
            }
            if (fields.size && [...fields.keys()].every(key => Number.isInteger(key) && key > 0 && key <= fields.size)) {
                return Array.from({ length: fields.size }, (_, i) => fields.get(i + 1));
            }
            return fields;
        }
        default: throw new Error('Unsupported Lua value for CBOR');
    }
}

function installCodecs(L, push) {
    const codecs = {
        DecodeBase64: data => Buffer.from(data.toString('ascii'), 'base64'),
        EncodeBase64: data => data.toString('base64'),
        DecompressString: data => inflateSync(data, { maxOutputLength: maxBytes }),
        CompressString: data => deflateSync(data),
        DeserializeCBOR: data => decodeFirstSync(data, { preferMap: true, max_depth: 48, preventDuplicateKeys: true }),
        SerializeCBOR: () => encodeOne(readValue(L, 1, { entries: 150000, bytes: maxBytes })),
    };
    lua.lua_newtable(L);
    for (const [name, convert] of Object.entries(codecs)) {
        lua.lua_pushcfunction(L, state => {
            try {
                if ((name === 'CompressString' || name === 'DecompressString') && lua.lua_tointeger(state, 2) !== 1) {
                    throw new Error('Unsupported preview compression method');
                }
                let data;
                if (name !== 'SerializeCBOR') {
                    if (lua.lua_type(state, 1) !== lua.LUA_TSTRING) throw new Error('Expected a string');
                    const bytes = lua.lua_tolstring(state, 1);
                    if (bytes.length > maxBytes) throw new Error('Preview codec input exceeds size limit');
                    data = Buffer.from(bytes);
                }
                push(state, convert(data));
                return 1;
            } catch (error) {
                return lauxlib.luaL_error(state, to_luastring('%s'), to_luastring(error.message));
            }
        });
        lua.lua_setfield(L, -2, to_luastring(name));
    }
    lua.lua_setglobal(L, to_luastring('C_EncodingUtil'));
}

module.exports = { installCodecs };
