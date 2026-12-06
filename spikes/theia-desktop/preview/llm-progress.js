function redact(text, secrets) {
    for (const secret of secrets) text = text.replaceAll(secret, '[redacted]');
    return text;
}

function redactFragments(secrets, write) {
    let tail = '';
    return {
        append(delta) {
            const text = redact(tail + delta, secrets);
            let keep = 0;
            for (const secret of secrets) {
                const limit = Math.min(text.length, secret.length - 1);
                for (let length = limit; length > keep; length--) {
                    if (text.endsWith(secret.slice(0, length))) {
                        keep = length;
                        break;
                    }
                }
            }
            tail = keep ? text.slice(-keep) : '';
            write(text.slice(0, text.length - keep));
        },
        finish() {
            write(tail);
            tail = '';
        },
    };
}

function progressQueue(notify) {
    let queued = '';
    let timer;
    const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        if (!queued) return;
        const delta = queued;
        queued = '';
        notify?.({ kind: 'text', delta });
    };
    return {
        text(delta) {
            if (!notify || !delta) return;
            queued += delta;
            if (!timer) timer = setTimeout(flush, 25);
        },
        tool(index, label, state) {
            flush();
            notify?.({ kind: 'tool', index, label, state });
        },
        flush,
    };
}

module.exports = { redact, redactFragments, progressQueue };
