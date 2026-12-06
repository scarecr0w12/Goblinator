function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
}

function field(label, input) {
    const group = node('label', 'studio-llm-field', label);
    group.append(input);
    return group;
}

function input(type, placeholder, cap) {
    const value = node('input');
    value.type = type;
    value.placeholder = placeholder;
    value.maxLength = cap;
    value.autocomplete = 'off';
    value.spellcheck = false;
    return value;
}

function button(label, action) {
    const value = node('button', 'studio-author-button', label);
    value.type = 'button';
    value.addEventListener('click', action);
    return value;
}

module.exports = { button, field, input, node };
