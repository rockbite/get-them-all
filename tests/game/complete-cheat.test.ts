import assert from 'node:assert/strict';
import test from 'node:test';
import { CompleteCheatCommand } from '../../src/debug/CompleteCheatCommand';
import { CheatCommandRegistry } from '../../src/debug/CheatCommandRegistry';

test('complete exposes a repeatable presentation shortcut and rejects invalid or unavailable previews', () => {
  const registry = new CheatCommandRegistry(), errors: string[] = [];
  let available = true, shown = 0;
  const command = new CompleteCheatCommand(() => available, () => { ++shown; });
  registry.register(command);
  const context = { print(message: string, tone?: string) { if (tone === 'error') errors.push(message); },
    resetSave() { throw Error('A completion preview must not reset the save.'); }, toggleFpsOverlay: () => false };
  assert.equal(command.button.label, 'Complete preview');
  registry.execute('complete', ['1'], context); assert.equal(shown, 0);
  available = false; registry.execute('complete', [], context); assert.equal(shown, 0);
  available = true; registry.execute('complete', [], context); registry.execute('complete', [], context);
  assert.equal(shown, 2); assert.equal(errors.length, 2);
});
