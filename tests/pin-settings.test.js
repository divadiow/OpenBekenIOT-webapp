const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../vue/info.vue'), 'utf8');
const script = source.match(/<script>([\s\S]*?)<\/script>/)[1];
const plain = value => JSON.parse(JSON.stringify(value));

function editor(reply) {
    const requests = [];
    let startupCommand = '';
    const context = vm.createContext({
        module: { exports: {} },
        window: { device: 'http://device', getComponent() {} },
        console: { log() {}, error() {}, warn() {} },
        alert() {},
        fetch: async (url, options) => {
            requests.push({ url, ...options });
            if(options && url.endsWith('/api/pins')) {
                const settings = JSON.parse(options.body);
                if(settings.deviceCommand !== undefined) startupCommand = settings.deviceCommand;
            }
            const response = reply ? await reply(url, options) : {
                ok: true, status: 200,
                json: async () => url.endsWith('/api/info') ? { startcmd: startupCommand } : { success: 200, msg: 'OK' }
            };
            response.text = async () => JSON.stringify(await response.json());
            return response;
        }
    });
    vm.runInContext(script, context);
    const component = context.module.exports;
    const state = { ...component.data(), ...component.methods };
    state.supportsClientDeviceDB = true;
    state.pins = {
        rolenames: [' ', 'Btn', 'Rel', 'SM2135DAT', 'ShutterA'],
        roles: Array(8).fill(0), channels: Array(8).fill(0), channels2: Array(8).fill(0)
    };
    state.savedChannels2 = Array(8).fill(0);
    state.refreshTemplate = () => {};
    return { state, requests };
}

test('copies pin roles using the names advertised by the device', () => {
    const { state } = editor();
    state.selectedDevice = { pins: { 6: 'Relay;1', 7: 'ShutterA;2;5' } };
    state.useDevice();
    assert.equal(state.pins.roles[6], 2);
    assert.equal(state.pins.roles[7], 4);
    assert.equal(state.pins.channels2[7], 5);
});

test('copies role-only pins and clears omitted secondary channels', () => {
    const { state } = editor();
    state.pins.channels2[6] = 9;
    state.selectedDevice = { pins: { 6: 'SM2135_DAT' } };
    assert.doesNotThrow(() => state.useDevice());
    assert.equal(state.pins.roles[6], 3);
    assert.equal(state.pins.channels[6], 0);
    assert.equal(state.pins.channels2[6], 0);
});

test('leaves the form unchanged if a template needs an unavailable role or pin', () => {
    for (const pins of [{ 6: 'NoSuchRole;1' }, { 20: 'Rel;1' }, { 6: 'Rel;64' }]) {
        const { state } = editor();
        const original = plain(state.pins);
        state.selectedDevice = { pins };
        state.useDevice();
        assert.deepEqual(plain(state.pins), original);
        assert.ok(state.error);
    }
});

test('keeps mask values distinct from legacy flag indices', () => {
    for (const flags of ['9223372036854775809', 0]) {
        const { state } = editor();
        state.selectedDevice = { pins: {}, flags };
        state.useDevice();
        assert.equal(String(state.deviceFlag), String(flags));
        assert.equal(state.deviceFlagMode, 'mask');
    }
    const { state } = editor();
    state.selectedDevice = { pins: {}, flag: 0 };
    state.useDevice();
    assert.equal(String(state.deviceFlag), '0');
    assert.equal(state.deviceFlagMode, 'index');
});

test('does not reuse the previous template flags when the next template omits them', () => {
    const { state } = editor();
    state.selectedDevice = { pins: {}, flags: '9223372036854775809' };
    state.useDevice();
    state.selectedDevice = { pins: { 6: 'Rel;1' } };
    state.useDevice();
    assert.equal(state.deviceFlag, '');
    assert.equal(state.pins.roles[6], 2);
    assert.equal(state.error, '');
});

test('rejects ambiguous or unsafe flags before changing the form', () => {
    for (const flags of ['-2147483648', '18446744073709551616', 9007199254740992]) {
        const { state } = editor();
        state.selectedDevice = { pins: { 6: 'Rel;1' }, flags };
        state.useDevice();
        assert.equal(state.pins.roles[6], 0);
        assert.match(state.error, /flags/i);
    }
});

test('sets flags and both channels before initializing roles and executing startup', async () => {
    const { state, requests } = editor();
    state.selectedDevice = { pins: { 6: 'Rel;2;5' }, flags: '9223372036854775809', command: 'backlog echo "ready"; startDriver NTP' };
    state.useDevice();
    await state.savePins();
    assert.equal(requests.length, 5);
    assert.equal(requests[0].body, 'Flags 9223372036854775809');
    assert.equal(requests[1].url, 'http://device/api/cmnd');
    assert.equal(requests[1].body, 'SetPinChannel 6 2 5');
    assert.deepEqual(Object.keys(JSON.parse(requests[2].body)), ['channels', 'roles']);
    assert.deepEqual(JSON.parse(requests[2].body), { channels: [0, 0, 0, 0, 0, 0, 2, 0], roles: [0, 0, 0, 0, 0, 0, 2, 0] });
    assert.deepEqual(JSON.parse(requests[3].body), { deviceCommand: 'backlog echo "ready"; startDriver NTP' });
    assert.equal(requests[4].url, 'http://device/api/info');
    assert.equal(state.savedChannels2[6], 5);
});

test('can clear a secondary channel, all flags and an explicit empty startup command', async () => {
    const { state, requests } = editor();
    state.pins.channels2[6] = 4;
    state.savedChannels2[6] = 4;
    state.selectedDevice = { pins: { 6: 'Rel;1' }, flags: '0', command: '' };
    state.useDevice();
    await state.savePins();
    assert.equal(requests[1].body, 'SetPinChannel 6 1 0');
    assert.equal(requests[0].body, 'Flags 0');
    assert.deepEqual(JSON.parse(requests[3].body), { deviceCommand: '' });
});

test('enables a single legacy flag without clearing other flags', async () => {
    const { state, requests } = editor();
    state.selectedDevice = { pins: {}, flag: 16 };
    state.useDevice();
    await state.savePins();
    assert.equal(requests.length, 2);
    assert.equal(requests[0].body, 'SetFlag 16 1');
});

test('does not send unspecified flags, startup commands or unchanged secondary channels', async () => {
    const { state, requests } = editor();
    state.selectedDevice = { pins: {}, flags: '' };
    state.useDevice();
    await state.savePins();
    assert.equal(requests.length, 1);
    assert.deepEqual(Object.keys(JSON.parse(requests[0].body)).sort(), ['channels', 'roles']);
});

test('stops after a failed request and reports the failure', async () => {
    const { state, requests } = editor(async (url, options) => ({
        ok: !options.body.startsWith('Flags'), status: options.body.startsWith('Flags') ? 400 : 200,
        json: async () => ({})
    }));
    state.selectedDevice = { pins: {}, flags: '64', command: 'startDriver NTP' };
    state.useDevice();
    await state.savePins();
    assert.equal(requests.length, 1);
    assert.match(state.error, /400/);
    assert.ok(requests.every(request => !request.body.includes('deviceCommand')));
});

test('reports startup commands silently ignored or escaped by older firmware', async () => {
    for (const returnedCommand of ['old command', 'echo \\"ready\\"']) {
        const { state } = editor(async url => ({
            ok: true, status: 200,
            json: async () => url.endsWith('/api/info') ? { startcmd: returnedCommand } : { success: 200, msg: 'OK' }
        }));
        state.selectedDevice = { pins: {}, command: 'echo "ready"' };
        state.useDevice();
        await state.savePins();
        assert.match(state.error, /startup command.*not.*saved/i);
        assert.equal(state.saveStatus, '');
    }
});

test('uses the startup command chosen when Save was clicked', async () => {
    const { state, requests } = editor(async () => {
        state.deviceCommand = 'echo edited later';
        return { ok: true, status: 200, json: async () => ({ startcmd: 'echo original' }) };
    });
    state.selectedDevice = { pins: {}, command: 'echo original' };
    state.useDevice();
    await state.savePins();
    assert.equal(JSON.parse(requests[1].body).deviceCommand, 'echo original');
    assert.equal(state.error, '');
});

test('validates both channels before making any request', async () => {
    for (const field of ['channels', 'channels2']) {
        const { state, requests } = editor();
        state.pins[field][6] = '1oops';
        await state.savePins();
        assert.equal(requests.length, 0);
        assert.match(state.error, /channel/i);
    }
});

test('pads the optional secondary-channel response and remembers it for saving', async () => {
    const { state } = editor(async () => ({ ok: true, json: async () => ({
        rolenames: [' ', 'Rel'], roles: [0, 1, 0], channels: [0, 1, 0], channels2: [0, 7]
    }) }));
    await state.getPins();
    assert.deepEqual(plain(state.pins.channels2), [0, 7, 0]);
    assert.deepEqual(plain(state.savedChannels2), [0, 7, 0]);
});
