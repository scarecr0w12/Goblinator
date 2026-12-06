const { LuaPreviewVm } = require('./lua-preview-vm');

let vm;
process.on('disconnect', () => process.exit(0));
process.on('message', ({ method, payload }) => {
    try {
        if (method === 'start') {
            vm = new LuaPreviewVm();
            process.send({ result: vm.start(payload) });
        } else if (method === 'interact' && vm) {
            process.send({ result: vm.interact(payload) });
        } else {
            throw new Error('Start Lua preview first.');
        }
    } catch (error) {
        process.send({ error: String(error.message).slice(0, 600) });
    }
});
