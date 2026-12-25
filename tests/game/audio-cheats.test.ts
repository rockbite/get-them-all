import assert from 'node:assert/strict';
import test from 'node:test';
import { registerAudioCheats, type AudioTool } from '../../src/debug/AudioCheatCommands';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';

test('audio tools occupy one main shortcut while wheel and existing typed aliases stay reachable', () => {
  const registry = new CheatCommandRegistry(), opened: AudioTool[] = [], errors: string[] = [];
  registerAudioCheats(registry, tool => opened.push(tool));
  const context = { print(message: string, tone?: string) { if (tone === 'error') errors.push(message); },
    resetSave() { throw Error('Audio tools must not reset gameplay.'); }, toggleFpsOverlay: () => false };
  const root = registry.list().filter(command => command.button && command.button.category !== 'audio');
  assert.deepEqual(root.map(command => command.name), ['audio']);
  assert.equal(registry.get('wheel')!.button!.label, 'Wheel');
  for (const command of registry.list()) {
    registry.execute(command.name, [], context);
    assert.equal(opened.at(-1), command.name);
    const count = opened.length; registry.execute(command.name, ['extra'], context);
    assert.equal(opened.length, count, 'invalid arguments cannot navigate away from the current tool');
  }
  registry.execute('synth', [], context); assert.equal(opened.at(-1), 'wheel');
  registry.execute('meter', [], context); assert.equal(opened.at(-1), 'master');
  registry.execute('vehicles', [], context); assert.equal(opened.at(-1), 'vehicles');
  assert.equal(errors.length, registry.list().length);
});
