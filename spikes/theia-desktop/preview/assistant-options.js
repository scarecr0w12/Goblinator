const providers = {
    compatible: { label: 'OpenAI-compatible', endpoint: '' },
    openai: { label: 'OpenAI', endpoint: 'https://api.openai.com/v1' },
    anthropic: { label: 'Anthropic', endpoint: 'https://api.anthropic.com/v1' },
    gemini: { label: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai' },
    ollama: { label: 'Ollama', endpoint: 'http://127.0.0.1:11434/v1' },
    openrouter: { label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1' },
};

const sections = { provider: 'Providers', agent: 'Agents', rule: 'Rules', skill: 'Skills', prompt: 'Prompts', mcp: 'MCP servers' };
const modes = { any: 'Any mode', ask: 'Ask', draft: 'Build an addon', edit: 'Edit existing addon' };
module.exports = { providers, sections, modes };
