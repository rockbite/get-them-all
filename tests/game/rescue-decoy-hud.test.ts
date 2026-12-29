import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite, Texture } from 'pixi.js';
import { rescueLayout, type RescueLayout } from '../../src/game/minigame/RescueLayout';
import type { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import type { HudKit } from '../../src/ui/HudKit';
import { RescueDecoyHud } from '../../src/ui/minigame/RescueDecoyHud';

class Label extends Container { text = ''; }

function fixture() {
  const labels: Label[] = [];
  const kit = {
    pill: (parent: Container) => parent.addChild(new Sprite(Texture.EMPTY)),
    label: (parent: Container, text: string) => {
      const label = parent.addChild(new Label()); label.text = text; labels.push(label); return label;
    },
  } as unknown as HudKit;
  const layout: RescueLayout = { ...rescueLayout(13), counterRotationPairs: undefined,
    crankDecoy: { commitSeconds: 3.6, spawns: [{ room: 0, spawn: [0, 0], count: 2 }] } };
  const states = [0, 1, 2].map(actorIndex => ({ actorIndex, room: 0, targetWheel: 1,
    targetPort: 0, remaining: 3.6, active: false }));
  const actors = [{ x: 80, z: 140 }, { x: 100, z: 180 }, { x: 160, z: 240 }];
  const puzzle = { layout, decoyTargets: states, actors,
    wheels: layout.wheels.map(() => ({ angularSpeed: 0 })) } as unknown as RescuePuzzle;
  const projections: number[][] = [];
  const scene = { projectPerson(x: number, z: number, out: { x: number; y: number }) {
    projections.push([x, z]); out.x = x; out.y = z;
  } };
  const hud = new RescueDecoyHud(kit);
  const intents = hud.root.children[1] as Container;
  return { labels, states, actors, projections, puzzle, scene, hud, intents };
}

test('decoy cues group committed threats and track their real positions without rebuilding labels', () => {
  const { hud, puzzle, states, scene, labels, intents, projections, actors } = fixture();
  try {
    hud.configure(puzzle); hud.show(true); hud.pose(puzzle, scene);
    const count = labels.length;
    assert.equal(intents.children.filter(child => child.visible).length, 0);
    assert.ok(labels.some(label => label.text === 'No active lure'));
    states[0].active = states[1].active = true;
    hud.pose(puzzle, scene);
    assert.equal(intents.children.filter(child => child.visible).length, 1,
      'threats sharing a room and target use one intent marker');
    assert.deepEqual(projections.at(-1), [90, 160], 'projection receives the actual group centroid');
    assert.ok(labels.some(label => label.text === '→ B · 3.6s'));
    assert.ok(labels.some(label => label.text === 'Active lures: 1'));
    actors[0].x += 10; actors[1].x += 10;
    states[0].remaining = states[1].remaining = 2.4;
    states[2].active = true; states[2].targetWheel = 2;
    hud.pose(puzzle, scene);
    assert.equal(intents.children.filter(child => child.visible).length, 2);
    assert.deepEqual(projections.slice(-2), [[100, 160], [160, 240]]);
    assert.ok(labels.some(label => label.text === '→ B · 2.4s'));
    assert.ok(labels.some(label => label.text === '→ C · 3.6s'));
    assert.ok(labels.some(label => label.text === 'Active lures: 2'));
    hud.configure(puzzle); hud.pose(puzzle, scene);
    assert.equal(labels.length, count, 'updates and same-board retries retain the owned label pool');
  } finally { hud.destroy(); }
});

test('decoy cues suppress protected actors and disappear for panels, resets and old boards', () => {
  const { hud, puzzle, states, scene, labels, intents } = fixture();
  try {
    hud.configure(puzzle); hud.show(true);
    states[0].active = true;
    hud.pose(puzzle, scene);
    assert.equal(intents.children.filter(child => child.visible).length, 1);
    states[0].active = false; states[0].room = -1;
    hud.pose(puzzle, scene);
    assert.equal(intents.children.filter(child => child.visible).length, 0,
      'an entering actor may retain its target but must lose its visible corridor cue');
    assert.ok(labels.some(label => label.text === 'No active lure'));
    states[1].active = true; hud.pose(puzzle, scene); hud.show(false);
    assert.equal(hud.root.visible, false, 'result and exit panels hide the mechanic overlays');
    states[1].active = false; hud.show(true); hud.pose(puzzle, scene);
    assert.equal(intents.children.filter(child => child.visible).length, 0);
    const first = labels[0];
    hud.configure({ ...puzzle, layout: rescueLayout(13) } as RescuePuzzle); hud.show(true);
    assert.equal(hud.root.visible, false);
    assert.equal(first.destroyed, true);
    assert.equal(intents.children.length, 0);
  } finally { hud.destroy(); }
});
