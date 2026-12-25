import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, Texture, updateRenderGroupTransforms } from 'pixi.js';
import 'pixi.js/events';
import type { HudKit } from '../../src/ui/HudKit';
import { AdOfferHud } from '../../src/ui/AdOfferHud';
import { HudEntryTransition } from '../../src/ui/HudEntryTransition';
import { HudDialog } from '../../src/ui/HudDialog';
import { HudInput } from '../../src/ui/HudInput';
import { HudModal } from '../../src/ui/HudModal';
import { UpgradeHold } from '../../src/ui/UpgradeHold';

function host() {
  const browser = new EventTarget();
  Object.assign(globalThis, { window: browser, document: new EventTarget(), Element: class {} });
  const key = (type: 'keydown' | 'keyup', key: string, shiftKey = false) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { key, shiftKey });
    browser.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { browser, key };
}

const rect = { x: 0, y: 0, width: 50, height: 50 };
function touch(boundary: EventBoundary, type: string, x = 10, pointerId = 1) {
  const event = new FederatedPointerEvent(boundary);
  Object.assign(event, { type, button: 0, pointerType: 'touch', isPrimary: true, pointerId });
  event.global.set(x, 10);
  return event;
}

test('a control uses the current callback and buys once per tap or hold, with cancellation on drag, interruption and removal', () => {
  const { browser } = host();
  const parent = new Container({ eventMode: 'passive' });
  parent.addChild(new Container({ label: 'world', eventMode: 'static', hitArea: { contains: () => true } }));
  const boundary = new EventBoundary(parent);
  boundary.enableGlobalMoveEvents = false;
  const route = (type: string, x = 10, id = 1) => boundary.mapEvent(touch(boundary, type, x, id));
  const input = new HudInput(parent);
  const abort = new AbortController();
  const hold = new UpgradeHold(abort.signal);
  let buys = 0;
  const progress: boolean[] = [];
  const control = { label: 'Buy', press: (down: boolean) => progress.push(down), hold, activate: () => { buys++; return true; } };
  const target = input.set('buy', rect, control);
  route('pointerdown');
  route('pointerup');
  assert.equal(buys, 1);
  route('pointerdown');
  hold.update(.1);
  hold.update(.1);
  route('pointerup');
  assert.equal(buys, 3);

  // Moving just two pixels can leave the button before Pixi records its first hover path.
  route('pointerdown', 49);
  route('pointermove', 51);
  assert.equal(hold.held, false);
  hold.update(.2);
  route('pointerup', 51);
  assert.equal(buys, 3);

  for (const interrupt of [
    () => route('pointermove', 25), // A drag inside a large control belongs to the scroll view.
    () => route('pointerupoutside'),
    () => browser.dispatchEvent(Object.assign(new Event('pointercancel'), { pointerId: 1 })),
    () => browser.dispatchEvent(new Event('blur')),
    () => { input.begin(); input.end(); },
    () => input.set('buy', rect, { ...control, disabled: true }),
  ]) {
    input.set('buy', rect, control);
    route('pointerdown');
    interrupt();
    assert.equal(hold.held, false, 'release repeat purchases before the next clock tick');
    route('pointerup');
    hold.update(.2);
    assert.equal(buys, 3);
    assert.equal(hold.held, false);
    assert.equal(progress.at(-1), false);
  }
  input.set('buy', rect, { label: 'Open', activate: source => { assert.equal(source, target); buys += 10; } });
  route('pointerdown');
  route('pointerup', 11, 2);
  assert.equal(buys, 3);
  route('pointerup', 11);
  assert.equal(buys, 13);
  input.destroy();
  abort.abort();
});

test('a station hold keeps buying after a downward drag and stops when its finger lifts outside', () => {
  host();
  const stage = new Container({ eventMode: 'passive', isRenderGroup: true });
  const boundary = new EventBoundary(stage);
  boundary.enableGlobalMoveEvents = false;
  const input = new HudInput(stage);
  const abort = new AbortController();
  const hold = new UpgradeHold(abort.signal);
  let buys = 0;
  input.set('station-buy', rect, {
    label: 'Upgrade', hold, keepPressedOnDrag: true, activate: () => { buys++; return true; },
  });
  input.set('below', { ...rect, y: 50 }, { label: 'Below', activate: () => assert.fail('drag activated another control') });
  updateRenderGroupTransforms(stage.renderGroup!);
  const route = (type: string, y: number, id = 1) => {
    const event = touch(boundary, type, 10, id);
    event.global.y = y;
    boundary.mapEvent(event);
  };
  route('pointerdown', 10);
  hold.update(.1);
  route('pointermove', 30);
  route('pointermove', 65);
  hold.update(.1);
  route('pointerup', 65, 2);
  hold.update(.1);
  assert.equal(buys, 3);
  route('pointerup', 65);
  assert.equal(hold.held, false);
  hold.update(.1);
  assert.equal(buys, 3);

  // Lifting outside before the first repeat must not turn the drag into a tap.
  route('pointerdown', 10);
  route('pointermove', 65);
  route('pointerup', 65);
  assert.equal(buys, 3);
  input.destroy();
  abort.abort();
});

test('stacked modals capture empty space, trap Tab and Escape, and restore the opener', () => {
  const { key } = host();
  const stage = new Container({ eventMode: 'passive' });
  const scene = new HudInput(stage);
  const page = stage.addChild(new Container());
  const detail = stage.addChildAt(new Container(), 0); // Visual tree order can differ from opening order.
  const pageInput = new HudInput(page), detailInput = new HudInput(detail);
  let pageCloses = 0, detailCloses = 0, activated = '';
  const pageModal = new HudModal(page, () => { pageCloses++; pageModal.close(); });
  const detailModal = new HudModal(detail, () => { detailCloses++; detailModal.close(); });
  const action = (label: string) => ({ label, activate: () => { activated = label; } });
  const opener = scene.set('open', rect, action('world'));
  const back = pageInput.set('back', rect, action('back'));
  pageInput.set('disabled', rect, { ...action('disabled'), disabled: true });
  const info = pageInput.set('info', rect, action('info'));
  detailInput.set('done', rect, action('done'));
  const hits = new EventBoundary(stage);
  assert.equal(hits.hitTest(5, 5)?.label, opener.label);
  scene.focus('open');
  pageModal.showModal();
  assert.equal(hits.hitTest(500, 700)?.label, 'modal-shield');
  assert.equal(hits.hitTest(5, 5)?.label, info.label);
  key('keydown', 'Tab');
  key('keydown', 'Enter');
  key('keyup', 'Enter');
  assert.equal(activated, 'back');
  key('keydown', 'Tab', true);
  key('keydown', ' ');
  key('keyup', ' ');
  assert.equal(activated, 'info');
  detailModal.showModal();
  assert.equal(hits.hitTest(5, 5)?.label, 'done');
  back.emit('pointerdown', touch(hits, 'pointerdown'));
  back.emit('pointerup', touch(hits, 'pointerup'));
  assert.equal(activated, 'info');
  key('keydown', 'Tab');
  key('keydown', 'Enter');
  key('keyup', 'Enter');
  assert.equal(activated, 'done');
  assert.equal(key('keydown', 'Escape'), true);
  assert.equal(detailCloses, 1);
  assert.equal(pageCloses, 0);
  key('keydown', 'Enter'); key('keyup', 'Enter');
  assert.equal(activated, 'info');
  key('keydown', 'Escape');
  key('keydown', 'Enter'); key('keyup', 'Enter');
  assert.equal(activated, 'world');
  assert.equal(HudModal.active, false);
  pageModal.destroy(); detailModal.destroy();
  scene.destroy(); pageInput.destroy(); detailInput.destroy();
});

test('text-entry dialogs settle before native focus and stay aligned through keyboard layout', () => {
  const { browser } = host();
  Object.assign(browser, { matchMedia: () => ({ matches: false }) });
  const kit = { rule: (parent: Container) => parent.addChild(new Container()) } as unknown as HudKit;
  const dialog = new HudDialog(kit, 'Edit username', .5, () => dialog.close());
  dialog.layout(340, 224, 844, 0, 0);
  dialog.open();
  assert.notEqual(dialog.face.scale.x, 1, 'ordinary dialog entrances still animate');
  dialog.finishEntrance();
  assert.equal(dialog.face.scale.x, 1);
  assert.equal(dialog.face.y, 310);
  dialog.update(.016);
  assert.equal(dialog.face.y, 310, 'no entrance motion remains after native focus');
  dialog.layout(340, 224, 844, 0, 344);
  assert.equal(dialog.face.y, 138);
  assert.equal(dialog.input.root.y, dialog.face.y);
  dialog.revealPage();
  dialog.finishEntrance();
  dialog.update(.016);
  assert.equal(dialog.face.y, 138, 'switching to an editing page also settles synchronously');
  dialog.destroy();
});

test('an outside tap activates only the top dialog’s available close control', () => {
  const { browser } = host();
  Object.assign(browser, { matchMedia: () => ({ matches: true }) });
  const stage = new Container({ eventMode: 'passive', isRenderGroup: true });
  const world = new HudInput(stage);
  let worldTaps = 0;
  world.set('world', { x: 0, y: 0, width: 390, height: 400 }, { label: 'World', activate: () => worldTaps++ });
  const kit = { rule: (parent: Container) => parent.addChild(new Container()), art: (parent: Container) => parent.addChild(new Container()), panel() {}, icon() {} } as unknown as HudKit;
  const page = new HudDialog(kit, 'Page', .5, () => page.close());
  const detail = new HudDialog(kit, 'Detail', .5, () => assert.fail('use the button action'));
  stage.addChild(page.root, detail.root);
  page.layout(300, 300, 400, 0, 0);
  detail.layout(200, 150, 400, 0, 0);
  page.closeButton(270, 30, 'Close page', () => page.close());
  const setClose = (disabled: boolean) => {
    detail.input.begin();
    detail.closeButton(170, 30, 'Close detail', () => detail.close(), disabled);
    detail.input.end();
  };
  page.open();
  detail.open();

  const boundary = new EventBoundary(stage);
  const route = (type: string, x: number, y: number) => {
    updateRenderGroupTransforms(stage.renderGroup!);
    const event = touch(boundary, type, x);
    event.global.y = y;
    boundary.mapEvent(event);
  };
  const tap = (x: number, y: number) => { route('pointerdown', x, y); route('pointerup', x, y); };
  tap(12, 12); // No close control yet.
  setClose(true);
  tap(12, 12); // Disabled while busy.
  setClose(false);
  detail.input.begin(); detail.input.end();
  tap(12, 12); // This page has hidden its close control.
  assert.equal(detail.modal.open, true);
  setClose(false);
  tap(150, 180); // Blank panel interior.
  route('pointerdown', 12, 12); route('pointermove', 32, 12); route('pointerup', 32, 12);
  route('pointerdown', 150, 180); route('pointerup', 12, 12);
  route('pointerdown', 12, 12); route('pointerup', 265, 155); // From backdrop onto the X.
  assert.equal(detail.modal.open, true);
  tap(12, 12);
  assert.equal(detail.modal.open, false);
  detail.open();
  tap(265, 155);
  assert.equal(detail.modal.open, false);
  assert.equal(page.modal.open, true);
  assert.equal(worldTaps, 0);
  tap(12, 12);
  assert.equal(page.modal.open, false);
  assert.equal(worldTaps, 0);
  tap(12, 12);
  assert.equal(worldTaps, 1);
  detail.destroy(); page.destroy(); world.destroy();
});

test('a venue popup blocks the No Ads shortcut while its eligible offer stays visible', () => {
  const { browser } = host();
  Object.assign(browser, { matchMedia: () => ({ matches: false }) });
  const art = (parent: Container) => parent.addChild(new Container());
  const kit = { panel: art, label: (parent: Container) => Object.assign(art(parent), { text: '', style: {} }), icon: art, texture: () => Texture.WHITE } as unknown as HudKit;
  const venue = new HudEntryTransition({ isRenderGroup: true, eventMode: 'passive' });
  const offers = new AdOfferHud(kit, () => {});
  venue.addChild(offers.root);
  offers.root.position.set(8, 50);
  const update = (enabled: boolean, eligible = true) => {
    venue.updateForLevel({ drainingLevel: false }, 1);
    offers.update(enabled, eligible);
    updateRenderGroupTransforms(venue.renderGroup!);
  };
  update(true);
  const shortcut = offers.root.getChildByLabel('hud-remove-ad-breaks', true)!;
  const hits = new EventBoundary(venue);
  const visible = () => {
    for (let p: Container | null = shortcut; p; p = p.parent) {
      if (!p.visible || !p.renderable) return false;
    }
    return true;
  };
  for (const enabled of [true, false, true]) {
    update(enabled);
    assert.equal(shortcut.getGlobalAlpha(), 1);
    assert.equal(visible(), true);
    assert.equal(hits.hitTest(20, 60) === shortcut, enabled);
  }
  update(false, false);
  assert.equal(visible(), false);
  offers.destroy();
  venue.destroy({ children: true });
});
