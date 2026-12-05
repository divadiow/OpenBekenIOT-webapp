const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = vm.createContext({ console: { log() {} }, TextEncoder });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../templateParser.js'), 'utf8'), context);
const parse = template => context.processJSON(JSON.stringify(template));
const template = values => ({ chip: 'BK7231N', board: 'CB2S', pins: {}, ...values });

test('imports an OpenBeken template without optional board metadata', () => {
    const result = parse({ chip: 'BK7231N', pins: { 6: 'Rel;1' } });
    assert.match(result.scr, /setPinChannel 6 1; setPinRole 6 Rel\n/);
});

test('continues to import Tuya configuration profiles', () => {
    const result = parse({ name: 'Socket', device_configuration: { rl1_pin: 6 } });
    assert.match(result.scr, /setPinRole 6 Rel; setPinChannel 6 1\n/);
});

test('defaults omitted channels and translates legacy pin names', () => {
    const result = parse(template({ pins: { 6: 'Relay', 7: ' SM2135_DAT ', 8: 'Button_n; 2 ' } }));
    assert.match(result.scr, /setPinChannel 6 0; setPinRole 6 Rel\n/);
    assert.match(result.scr, /setPinChannel 7 0; setPinRole 7 SM2135DAT\n/);
    assert.match(result.scr, /setPinChannel 8 2; setPinRole 8 Btn_n\n/);
    assert.doesNotMatch(result.scr, /undefined/);
});

test('keeps an explicit secondary channel, including zero', () => {
    const result = parse(template({ pins: { 6: 'dInput;1;7', 7: 'dInput;2;0' } }));
    assert.match(result.scr, /setPinChannel 6 1 7; setPinRole 6 dInput\n/);
    assert.match(result.scr, /setPinChannel 7 2 0; setPinRole 7 dInput\n/);
});

test('configures flags and channels before initializing outputs', () => {
    const result = parse(template({ pins: { 6: 'PWM;1;2' }, flags: '65536', command: 'PowerSave 1' }));
    assert.deepEqual(result.scr.trim().split('\n'), [
        'Flags 65536',
        'backlog setPinChannel 6 1 2; setPinRole 6 PWM',
        'StartupCommand "PowerSave 1"'
    ]);
});

test('distinguishes unspecified flags from an explicit zero mask', () => {
    for (const flags of [undefined, null, '', ' ']) {
        assert.doesNotMatch(parse(template({ flags })).scr, /^Flags /m);
    }
    for (const flags of [0, '0']) {
        assert.match(parse(template({ flags })).scr, /^Flags 0$/m);
    }
});

test('preserves every bit of a decimal 64-bit mask', () => {
    for (const flags of ['4294967296', '9223372036854775809', '18446744073709551615']) {
        assert.match(parse(template({ flags })).scr, new RegExp('^Flags ' + flags + '$', 'm'));
    }
});

test('enables a legacy flag index without replacing the flag mask', () => {
    for (const flag of [0, 6, 63]) {
        const result = parse(template({ flag }));
        assert.match(result.scr, new RegExp('^SetFlag ' + flag + ' 1$', 'm'));
        assert.doesNotMatch(result.scr, /^Flags /m);
    }
    assert.match(parse(template({ flag: 6, flags: '1024' })).scr, /^Flags 1024$/m);
    assert.doesNotMatch(parse(template({ flag: 6, flags: '1024' })).scr, /^SetFlag /m);
});

test('does not apply invalid or ambiguous flags', () => {
    for (const value of [{ flag: 4352 }, { flags: '-2147483648' }, { flags: '18446744073709551616' }, { flags: 9007199254740992 }]) {
        assert.throws(() => parse(template(value)), /flag/i);
        const result = context.processJSON_OpenBekenTemplateStyle(template(value));
        assert.doesNotMatch(result.scr, /^(Flags|SetFlag) /m);
        assert.match(result.desc, /WARNING.*flag/i);
    }
});

test('clears the old generated script when the replacement template is invalid', () => {
    const source = fs.readFileSync(path.join(__dirname, '../vue/import.vue'), 'utf8');
    context.module = { exports: {} };
    context.window = { getComponent() {} };
    vm.runInContext(source.match(/<script>([\s\S]*?)<\/script>/)[1], context);
    const component = context.module.exports;
    const state = { ...component.data(), ...component.methods, generateTextElem: { innerHTML: '' } };
    state.importTemplateText = JSON.stringify(template({ flags: '1024' }));
    state.refreshTemplateImport();
    assert.match(state.generatedScriptText, /Flags 1024/);
    state.importTemplateText = JSON.stringify(template({ flag: 4352 }));
    state.refreshTemplateImport();
    assert.equal(state.generatedScriptText, '');
    assert.match(state.generateTextElem.innerHTML, /Failed/);
});
