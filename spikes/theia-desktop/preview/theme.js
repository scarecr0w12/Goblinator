const { ThemeService } = require('@theia/core/lib/browser/theming');
const { MonacoThemingService } = require('@theia/monaco/lib/browser/monaco-theming-service');
const { languages } = require('@theia/monaco-editor-core');
const colors = require('./iron-and-ember.json');
require('./workbench.css');

const themeId = 'iron-and-ember';

const xmlTokenizer = {
    tokenizer: {
        root: [
            [/<!--/, 'comment', '@comment'],
            [/<!\[CDATA\[/, 'delimiter', '@cdata'],
            [/(<\/?)([\w:.-]+)/, ['delimiter', 'tag'], '@tag'],
            [/&[\w#]+;/, 'string.escape'],
        ],
        comment: [
            [/-->/, 'comment', '@pop'],
            [/./, 'comment'],
        ],
        cdata: [
            [/\]\]>/, 'delimiter', '@pop'],
            [/./, 'string'],
        ],
        tag: [
            [/\/?>/, 'delimiter', '@pop'],
            [/[a-zA-Z_:][\w:.-]*/, 'attribute.name'],
            [/=/, 'delimiter'],
            [/"[^"]*"|'[^']*'/, 'attribute.value'],
            [/\s+/, 'white'],
        ],
    },
};

function configureStudioTheme(container) {
    const themeService = container.get(ThemeService);
    container.get(MonacoThemingService).registerParsedTheme({
        id: themeId,
        label: colors.name,
        uiTheme: 'vs-dark',
        json: colors,
        includes: {},
    });

    const updateChrome = () => {
        document.body.classList.toggle('addon-studio-iron-ember', themeService.getCurrentTheme().id === themeId);
    };
    themeService.onDidColorThemeChange(updateChrome);
    updateChrome();

    // The standalone composition does not load a built-in XML grammar.
    if (!languages.getLanguages().some(language => language.id === 'xml')) {
        languages.register({ id: 'xml', aliases: ['XML'], extensions: ['.xml'], mimetypes: ['text/xml'] });
        languages.setMonarchTokensProvider('xml', xmlTokenizer);
    }
}

module.exports = { configureStudioTheme };
