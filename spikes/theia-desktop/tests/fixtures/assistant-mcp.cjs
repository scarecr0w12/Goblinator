const { Server } = require('@modelcontextprotocol/sdk/server');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');

function fixtureServer(onCall = () => {}) {
    const server = new Server({ name: 'addon-studio-fixture', version: '1.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: [
            { name: 'fixture_lookup', description: 'Returns a fixture label', inputSchema: {
                type: 'object', properties: { label: { type: 'string' } }, required: ['label'], additionalProperties: false,
            } },
            { name: 'unapproved', inputSchema: { type: 'object' } },
        ],
    }));
    server.setRequestHandler(CallToolRequestSchema, async request => {
        await onCall(request.params);
        return { content: [{ type: 'text', text: 'Fixture result · ' + request.params.arguments?.label }] };
    });
    return server;
}

if (require.main === module) {
    const delay = require('node:timers/promises').setTimeout;
    const pause = Number(process.argv[2]) || 0;
    fixtureServer(() => delay(pause)).connect(new StdioServerTransport()).catch(() => { process.exitCode = 1; });
}

module.exports = { fixtureServer };
