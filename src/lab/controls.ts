import { limits, type SceneSettings } from '../game/settings';

type RangeKey = keyof typeof limits;
type ColorKey = 'doorColor' | 'wallColor' | 'floorColor' | 'humanColor';
type Read = () => SceneSettings;
type Edit = (patch: Partial<SceneSettings>) => void;

function group(parent: HTMLElement, title: string, expanded = true, palette = false) {
  const section = document.createElement('details');
  section.className = 'control-group';
  section.open = expanded;
  const summary = document.createElement('summary');
  summary.textContent = title;
  const fields = document.createElement('div');
  fields.className = palette ? 'fields palette' : 'fields';
  section.append(summary, fields);
  parent.append(section);
  return fields;
}

export function buildControls(
  scene: HTMLElement,
  humans: HTMLElement,
  read: Read,
  edit: Edit,
  previewBounce: () => void,
) {
  const refreshers: Array<() => void> = [];

  function color(parent: HTMLElement, key: ColorKey, name: string) {
    const row = document.createElement('label');
    row.className = 'color-field';
    const label = document.createElement('span');
    label.textContent = name;
    const input = document.createElement('input');
    input.type = 'color';
    input.name = key;
    input.id = key;
    row.htmlFor = key;
    input.addEventListener('input', () => edit({ [key]: input.value }));
    row.append(input, label);
    parent.append(row);
    refreshers.push(() => {
      input.value = read()[key];
      input.title = name + ' ' + input.value.toUpperCase();
    });
  }

  function range(parent: HTMLElement, key: RangeKey, name: string, unit = '') {
    const [min, max, step] = limits[key];
    const row = document.createElement('div');
    row.className = 'range-row';
    const label = document.createElement('label');
    label.htmlFor = key;
    label.textContent = name;
    const input = document.createElement('input');
    input.type = 'range';
    input.id = key;
    input.name = key;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const output = document.createElement('output');
    output.htmlFor.add(key);
    const decimals = String(step).split('.')[1]?.length ?? 0;
    const refresh = () => {
      const value = read()[key];
      input.value = String(value);
      input.style.setProperty('--progress', (100 * (value - min) / (max - min)) + '%');
      output.value = value.toFixed(decimals) + unit;
    };
    input.addEventListener('input', () => {
      edit({ [key]: input.valueAsNumber });
      refresh();
    });
    row.append(label, input, output);
    parent.append(row);
    refreshers.push(refresh);
  }

  const palette = group(scene, 'Materials', true, true);
  color(palette, 'doorColor', 'Door');
  color(palette, 'wallColor', 'Walls');
  color(palette, 'floorColor', 'Ground');

  const light = group(scene, 'Light & surface');
  range(light, 'contrast', 'Contrast');
  range(light, 'shadowStrength', 'Shadow depth');
  range(light, 'roughness', 'Roughness');
  range(light, 'lightAngle', 'Light angle', '°');

  const gate = group(scene, 'Revolving door');
  range(gate, 'radius', 'Radius');
  range(gate, 'wingThickness', 'Blade thickness');
  range(gate, 'rotationSpeed', 'Spin (rad/s)');
  const bounce = document.createElement('button');
  bounce.type = 'button';
  bounce.className = 'motion-button';
  bounce.textContent = 'Preview bounce';
  bounce.addEventListener('click', previewBounce);
  gate.append(bounce);

  const walls = group(scene, 'Enclosure', false);
  range(walls, 'opening', 'Opening', '°');
  range(walls, 'wallHeight', 'Wall height');
  range(walls, 'wallThickness', 'Wall thickness');
  range(walls, 'wallLength', 'Wall length');
  range(walls, 'wallAngle', 'Wall angle', '°');
  range(walls, 'wallOffset', 'Wall offset');
  range(walls, 'offsetX', 'Gate position X');
  range(walls, 'offsetZ', 'Gate position Z');

  const cast = group(scene, 'Crowd', false);
  // A logarithmic slider keeps five, five thousand and a million reachable.
  // The paired number input keeps every intermediate count directly editable.
  const crowdRow = document.createElement('div');
  crowdRow.className = 'range-row crowd-count';
  const crowdLabel = document.createElement('label');
  crowdLabel.textContent = 'People';
  crowdLabel.htmlFor = 'crowdCount';
  const crowdRange = document.createElement('input');
  crowdRange.type = 'range';
  crowdRange.id = 'crowdCount';
  crowdRange.min = '0';
  crowdRange.max = String(Math.log10(limits.crowdCount[1]));
  crowdRange.step = '.001';
  const count = document.createElement('input');
  count.type = 'number';
  count.setAttribute('aria-label', 'Exact number of people');
  count.min = '1';
  count.max = String(limits.crowdCount[1]);
  const refreshCount = () => {
    count.value = String(read().crowdCount);
    crowdRange.value = String(Math.log10(read().crowdCount));
    crowdRange.setAttribute('aria-valuetext', count.value);
    crowdRange.style.setProperty('--progress', 100 * crowdRange.valueAsNumber / Number(crowdRange.max) + '%');
  };
  crowdRange.addEventListener('input', () => {
    edit({ crowdCount: Math.round(10 ** crowdRange.valueAsNumber) });
    refreshCount();
  });
  count.addEventListener('change', () => {
    if (Number.isFinite(count.valueAsNumber)) {
      edit({ crowdCount: Math.max(1, Math.min(limits.crowdCount[1], Math.round(count.valueAsNumber))) });
    }
    refreshCount();
  });
  crowdRow.append(crowdLabel, crowdRange, count);
  cast.append(crowdRow);
  refreshers.push(refreshCount);

  const bodyColor = group(humans, 'Material', true, true);
  color(bodyColor, 'humanColor', 'Body color');

  const head = group(humans, 'Head');
  range(head, 'headSize', 'Size', '×');
  range(head, 'headWidth', 'Width', '×');

  const torso = group(humans, 'Torso');
  range(torso, 'bodyHeight', 'Height', '×');
  range(torso, 'bodyWidth', 'Width', '×');
  range(torso, 'bodyDepth', 'Depth', '×');

  const legs = group(humans, 'Legs');
  range(legs, 'legLength', 'Length', '×');
  range(legs, 'legWidth', 'Thickness', '×');
  range(legs, 'legSpacing', 'Spacing', '×');

  const arms = group(humans, 'Arms');
  range(arms, 'armLength', 'Length', '×');
  range(arms, 'armSpacing', 'Spacing', '×');

  return () => { for (const refresh of refreshers) refresh(); };
}
