const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const parserSource = fs.readFileSync(path.join(__dirname, '../templateParser.js'), 'utf8');
const importSource = fs.readFileSync(path.join(__dirname, '../vue/import.vue'), 'utf8');
const template = command => ({ chip: 'BK7231N', board: 'CB2S', pins: {}, command });

function importer({ rejectStartup = false, rejectScript = false, storedCommand, onRequest } = {}) {
    const requests = [];
    let savedCommand = '';
    const context = vm.createContext({
        module: { exports: {} },
        TextEncoder,
        window: { device: 'http://device', getComponent() {} },
        console: { log() {}, error() {} },
        fetch: async (url, options) => {
            requests.push({ url, ...options });
            if(onRequest) onRequest(url, options);
            if(rejectScript && url.endsWith('/api/cmnd')) return new Response('Bad command', { status: 400 });
            if(url.endsWith('/api/pins')) {
                if(rejectStartup) return new Response('{"msg":"Startup command is too long"}', { status: 400 });
                savedCommand = JSON.parse(options.body).deviceCommand;
            }
            return new Response(JSON.stringify(url.endsWith('/api/info') ? {
                startcmd: storedCommand === undefined ? savedCommand : storedCommand
            } : { success: 200, msg: 'OK' }));
        }
    });
    vm.runInContext(parserSource, context);
    vm.runInContext(importSource.match(/<script>([\s\S]*?)<\/script>/)[1], context);
    const component = context.module.exports;
    const state = { ...component.data(), ...component.methods,
        generateTextElem: { innerHTML: '' }, progressTextElem: { innerHTML: '', textContent: '' }
    };
    return { context, state, requests };
}

test('saves long, quoted and multiline startup commands intact through the JSON API', async () => {
    for (const command of ['echo ' + 'x'.repeat(600), 'echo "ready"', 'PowerSave 1\r\nstartDriver NTP']) {
        const { state, requests } = importer();
        state.importTemplateText = JSON.stringify(template(command));
        state.refreshTemplateImport();
        assert.equal(state.startupCommandText, command);
        assert.ok(!state.generatedScriptText.includes(command));
        await state.applyScript();
        const startupRequests = requests.filter(request => request.url.endsWith('/api/pins'));
        assert.equal(startupRequests.length, 1);
        assert.deepEqual(JSON.parse(startupRequests[0].body), { deviceCommand: command });
        assert.equal(requests.at(-1).url, 'http://device/api/info');
        assert.match(state.progressTextElem.innerHTML, /Send done/);
    }
});

test('applies the edited startup text after the pin and flag script', async () => {
    const { state, requests } = importer();
    state.importTemplateText = JSON.stringify({ ...template('startDriver NTP'), pins: { 6: 'Rel;1' }, flags: '1024' });
    state.refreshTemplateImport();
    state.startupCommandText = 'backlog startDriver NTP; PowerSave 1';
    await state.applyScript();
    const postIndex = requests.findIndex(request => request.url.endsWith('/api/pins'));
    const flagIndex = requests.findIndex(request => request.body === 'Flags 1024');
    assert.ok(postIndex > flagIndex && flagIndex >= 0);
    assert.equal(JSON.parse(requests[postIndex].body).deviceCommand, state.startupCommandText);
    assert.equal(requests.filter(request => request.body && request.body.includes('startDriver NTP')).length, 1);
});

test('rejects an invalid replacement template without applying the previous script', async () => {
    const { state, requests } = importer();
    state.importTemplateText = JSON.stringify(template('startDriver NTP'));
    state.refreshTemplateImport();
    state.importTemplateText = '{ invalid';
    state.refreshTemplateImport();
    await state.applyScript();
    assert.equal(requests.length, 0);
    assert.equal(state.startupCommandText, null);
});

test('does not report completion after a failed or altered startup save', async () => {
    for (const options of [{ rejectStartup: true }, { storedCommand: 'old command' }]) {
        const { state } = importer(options);
        state.importTemplateText = JSON.stringify(template('startDriver NTP'));
        state.refreshTemplateImport();
        await state.applyScript();
        assert.doesNotMatch(state.progressTextElem.innerHTML, /Send done/);
        assert.match(state.progressTextElem.textContent, /Failed/i);
    }
});

test('stops before startup saving if a script command fails', async () => {
    const { state, requests } = importer({ rejectScript: true });
    state.importTemplateText = JSON.stringify(template('startDriver NTP'));
    state.refreshTemplateImport();
    await state.applyScript();
    assert.equal(requests.length, 1);
    assert.doesNotMatch(state.progressTextElem.innerHTML, /Send done/);
    assert.match(state.progressTextElem.textContent, /Failed/i);
});

test('uses the startup text chosen when Apply was clicked', async () => {
    const result = importer({ onRequest() { result.state.startupCommandText = 'echo edited later'; } });
    result.state.importTemplateText = JSON.stringify(template('echo original'));
    result.state.refreshTemplateImport();
    await result.state.applyScript();
    const request = result.requests.find(request => request.url.endsWith('/api/pins'));
    assert.equal(JSON.parse(request.body).deviceCommand, 'echo original');
});

test('keeps simple standalone scripts compatible and explains commands that need separate saving', () => {
    const { context } = importer();
    const simple = context.processJSON_OpenBekenTemplateStyle(template('startDriver NTP'));
    assert.match(simple.scr, /StartupCommand "startDriver NTP"/);
    for (const command of ['echo "ready"', 'PowerSave 1\nstartDriver NTP', 'x'.repeat(510), 'é'.repeat(255)]) {
        const result = context.processJSON_OpenBekenTemplateStyle(template(command));
        assert.doesNotMatch(result.scr, /StartupCommand/);
        assert.equal(result.startupCommand, command);
        assert.match(result.desc, /save.*startup.*separately/i);
    }
});

test('also separates startup commands derived from Tuya profiles', () => {
    const { context } = importer();
    const result = context.processJSON(JSON.stringify({ device_configuration: { ele_rx: 10, ele_tx: 11 } }), { separateStartupCommand: true });
    assert.equal(result.startupCommand, 'startDriver BL0942');
    assert.doesNotMatch(result.scr, /StartupCommand/);
});
