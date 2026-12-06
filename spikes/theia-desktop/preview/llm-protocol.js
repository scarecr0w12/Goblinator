/**
 * notifyProgress delivers bounded, request-scoped updates before complete resolves.
 * Text is append-only. Tool updates use a stable index with running, completed, or failed state.
 * The complete result remains the source of the final chat reply or the validated proposal input.
 */
function chatTitleError(value) {
    if (typeof value !== 'string' || !value.trim()) return 'Enter a chat title.';
    if (Array.from(value.trim()).length > 120) return 'Use 120 characters or fewer.';
    if (/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value)) return 'Enter a title on one line.';
    return '';
}

module.exports = { llmPath: '/services/addon-studio/llm', chatTitleError };
