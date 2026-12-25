import layouts from '../../game/data/station-layouts.json';
import { harborProps, type HarborProp, type HarborSpec, type ShoreSection } from '../../game/layouts/HarborGround';

export function terrainEditor(host: HTMLElement, spec: HarborSpec, commit: () => void) {
  host.replaceChildren();
  const style = document.createElement('label');
  const terraced = document.createElement('input');
  terraced.type = 'checkbox';
  terraced.checked = !!spec.terraced;
  terraced.onchange = () => { if (terraced.checked) spec.terraced=structuredClone(layouts['flood-harbor'].terrain.terraced); else delete spec.terraced; commit(); };
  style.append(terraced, ' Stepped city quay');
  host.append(style);
  const rowList = <T extends ShoreSection | HarborProp>(
    name: string,
    rows: T[],
    keys: (keyof T)[],
    create: () => T,
    min: number,
  ) => {
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (const key of [...keys, '']) head.appendChild(document.createElement('th')).textContent = String(key);
    for (const [index, row] of rows.entries()) {
      const tr = table.insertRow();
      for (const key of keys) {
        const field = key === 'kind' ? document.createElement('select') : document.createElement('input');
        if (field instanceof HTMLSelectElement) for (const k of harborProps) field.add(new Option(k, k));
        else {
          field.type = 'number';
          field.step = '.1';
        }
        field.value = String(row[key]);
        field.setAttribute('aria-label', name + ' ' + (index + 1) + ' ' + String(key));
        field.onchange = () => {
          const value = field instanceof HTMLSelectElement ? field.value : field.valueAsNumber;
          if (typeof value === 'number' && !Number.isFinite(value)) {
            field.value = String(row[key]);
            return;
          }
          const previous = row[key];
          Object.assign(row, { [key]: value });
          if (spec.shore.some((s, i, a) => s.left > s.right || (s.left === s.right && i !== a.length-1) || (i > 0 && s.depth <= a[i - 1].depth))) {
            row[key] = previous;
            field.value = String(previous);
            field.setCustomValidity('Each cross-section needs increasing depth and left below right.');
            field.reportValidity();
            field.oninput = () => field.setCustomValidity('');
            return;
          }
          commit();
        };
        tr.insertCell().append(field);
      }
      const remove = document.createElement('button');
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove ' + name + ' ' + (index + 1));
      remove.disabled = rows.length <= min;
      remove.onclick = () => {
        rows.splice(index, 1);
        commit();
      };
      tr.insertCell().append(remove);
    }
    const add = document.createElement('button');
    add.textContent = 'Add ' + name;
    add.onclick = () => {
      const item = create();
      if ('depth' in item && 'left' in item && item.left === item.right)
        rows.splice(rows.length-1, 0, { ...item, depth: (spec.shore.at(-2)!.depth+spec.shore.at(-1)!.depth)/2, left: spec.shore.at(-2)!.left, right: spec.shore.at(-2)!.right });
      else rows.push(item);
      commit();
    };
    host.append(table, add);
  };
  rowList(
    'shore section',
    spec.shore,
    ['depth', 'left', 'right'],
    () => ({ ...spec.shore.at(-1)!, depth: spec.shore.at(-1)!.depth + 2 }),
    2,
  );
  rowList(
    'landmark',
    spec.props,
    ['kind', 'depth', 'side', 'yaw'],
    () => ({ kind: 'buoy', depth: 4, side: 7, yaw: 0 }),
    0,
  );
}
