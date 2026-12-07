const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const Ajv = require('ajv');
const { referenceTools } = require('./assistant-local-tools');
const { version } = require('./package.json');

function createWowMcpServer() {
    const tools = referenceTools();
    const validator = new Ajv();
    const validators = new Map(Object.entries(tools).map(([name, tool]) => [name, validator.compile(tool.schema)]));
    const server = new Server({ name: 'goblinator-wow-reference', version }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: Object.entries(tools).map(([name, tool]) => ({
        name, title: tool.label, description: tool.description, inputSchema: tool.schema,
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    })) }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params: { name, arguments: args = {} } }) => {
        try {
            if (!validators.get(name)?.(args)) throw new Error('Enter valid arguments for a bundled reference tool.');
            const result = await tools[name].call(args);
            return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
        } catch (error) {
            return { isError: true, content: [{ type: 'text', text: error.message }] };
        }
    });
    return server;
}

if (require.main === module) createWowMcpServer().connect(new StdioServerTransport()).catch(error => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
});

module.exports = { createWowMcpServer };
