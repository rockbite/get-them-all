/**
 * The dashboard's JSON editor dialog. Bundled into `../assets/editor.js` by `npm run admin:editor`;
 * admin.js imports it on the first click of an Edit JSON button.
 */
import { EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  hoverTooltip,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  HighlightStyle,
  syntaxHighlighting,
  syntaxTree,
} from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { json, jsonLanguage } from '@codemirror/lang-json';
import { tags } from '@lezer/highlight';
import type { SyntaxNode } from '@lezer/common';
import {
  fillDefaults,
  formatPath,
  schemaAt,
  skeleton,
  typeLabel,
  validate,
  type JsonSchema,
  type Path,
} from '../jsonSchema';

export interface JsonEditorOptions {
  /** Usually the config key. */
  title: string;
  /** A short label such as "string · JSON". */
  kind?: string;
  description?: string;
  schema?: JsonSchema;
  value: string;
  /** An empty editor applies an empty string (JSON text keys treat blank as "use the game defaults"). */
  allowEmpty?: boolean;
  /** "Save" submits the surrounding form; "Apply" only fills the field. */
  submitLabel: string;
  onApply(compact: string): void;
}

const highlight = HighlightStyle.define([
  { tag: tags.propertyName, color: '#a1baf2' },
  { tag: tags.string, color: '#93d7a5' },
  { tag: tags.number, color: '#e7bc81' },
  { tag: [tags.bool, tags.null], color: '#feaba1' },
  { tag: [tags.brace, tags.squareBracket, tags.separator, tags.punctuation], color: '#989590' },
]);
const theme = EditorView.theme(
  {
    '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--field)', color: 'var(--text)' },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' },
    '.cm-content': { caretColor: 'var(--focus)' },
    '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--text-faint)', border: 'none' },
    '.cm-activeLine': { backgroundColor: '#ffffff08' },
    '.cm-activeLineGutter': { backgroundColor: '#ffffff0a' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
      backgroundColor: '#405ead66 !important',
    },
    '.cm-matchingBracket': { backgroundColor: '#405ead55', outline: 'none' },
    '.cm-tooltip': {
      backgroundColor: 'var(--surface-2)',
      border: '1px solid var(--line-strong)',
      borderRadius: '6px',
      color: 'var(--text)',
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent)', color: '#fff' },
    '.cm-completionDetail': { color: 'var(--text-faint)', fontStyle: 'normal', marginLeft: '1em' },
    '.cm-tooltip.cm-completionInfo': { maxWidth: '22rem', padding: '6px 9px' },
    '.cm-diagnostic': { padding: '4px 8px' },
    // CodeMirror draws these with data: SVG images, which the admin CSP blocks.
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy #feaba1',
      textDecorationSkipInk: 'none',
      textUnderlineOffset: '3px',
    },
    '.cm-lint-marker': { content: 'normal', width: '7px', height: '7px', borderRadius: '50%', margin: '0.55em auto 0' },
    '.cm-lint-marker-error': { backgroundColor: '#feaba1' },
    '.cm-gutter-lint': { width: '12px' },
    // Tooltips live in the editor's shadow root, out of reach of admin.css.
    '.json-hover': { maxWidth: '24rem', padding: '7px 10px', fontFamily: 'var(--sans)', fontSize: '12px', lineHeight: '1.45' },
    '.json-hover-head': { display: 'flex', gap: '8px', alignItems: 'baseline' },
    '.json-hover code': { fontFamily: 'var(--mono)', color: '#a1baf2' },
    '.json-hover .json-type': { fontFamily: 'var(--mono)', fontSize: '11px', color: '#e7bc81' },
    '.json-hover p': { margin: '4px 0 0', color: 'var(--text-muted)' },
    '.json-hover small': { display: 'block', marginTop: '4px', fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-faint)' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--active)', border: 'none', color: 'var(--text-muted)' },
  },
  { dark: true },
);

/** The path of keys and indices from the document root down to `node`. */
function pathOf(node: SyntaxNode | null, doc: string): Path {
  const path: Path = [];
  for (let n = node; n; n = n.parent) {
    const parent = n.parent;
    if (n.name === 'Property') {
      const name = n.getChild('PropertyName');
      if (name) path.unshift(JSON.parse(doc.slice(name.from, name.to)));
    } else if (parent?.name === 'Array' && !['[', ']', ','].includes(n.name)) {
      let index = 0;
      for (let s = n.prevSibling; s; s = s.prevSibling) if (!['[', ']', ','].includes(s.name)) index++;
      path.unshift(index);
    }
  }
  return path;
}
/** The node that holds the value at `path`, and for an object member its name. */
function nodeAt(state: EditorState, path: Path): { value: SyntaxNode; name?: SyntaxNode } | undefined {
  const doc = state.doc.toString();
  let value = syntaxTree(state).topNode.firstChild;
  let name: SyntaxNode | undefined;
  for (const part of path) {
    if (!value) return;
    let next: SyntaxNode | null = null;
    if (typeof part === 'string' && value.name === 'Object') {
      for (let p = value.firstChild; p; p = p.nextSibling) {
        const key = p.name === 'Property' && p.getChild('PropertyName');
        if (key && safeParse(doc.slice(key.from, key.to)) === part) {
          name = key;
          next = p.lastChild;
          break;
        }
      }
    } else if (typeof part === 'number' && value.name === 'Array') {
      let i = 0;
      for (let c = value.firstChild; c; c = c.nextSibling) {
        if (['[', ']', ','].includes(c.name)) continue;
        if (i++ === part) {
          next = c;
          break;
        }
      }
      name = undefined;
    }
    if (!next) return;
    value = next;
  }
  return value ? { value, name } : undefined;
}
function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
const constraints = (s: JsonSchema) =>
  [
    s.default !== undefined && `default ${JSON.stringify(s.default)}`,
    s.minimum !== undefined && `≥ ${s.minimum}`,
    s.exclusiveMinimum !== undefined && `> ${s.exclusiveMinimum}`,
    s.maximum !== undefined && `≤ ${s.maximum}`,
    s.exclusiveMaximum !== undefined && `< ${s.exclusiveMaximum}`,
  ].filter(Boolean) as string[];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | false | undefined)[]
) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) if (c) node.append(c);
  return node;
}

type Check = { ok: boolean; empty: boolean; message: string; problems: number };
function check(text: string, schema: JsonSchema | undefined, allowEmpty: boolean): Check {
  if (!text.trim())
    return allowEmpty
      ? { ok: true, empty: true, message: 'Empty · the game uses its defaults', problems: 0 }
      : { ok: false, empty: true, message: 'Enter a JSON value', problems: 1 };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { ok: false, empty: false, message: (e as Error).message, problems: 1 };
  }
  const problems = schema ? validate(schema, value) : [];
  if (problems.length)
    return {
      ok: false,
      empty: false,
      message: `${problems.length} schema problem${problems.length > 1 ? 's' : ''} · ${formatPath(problems[0].path)}: ${problems[0].message}`,
      problems: problems.length,
    };
  return { ok: true, empty: false, message: schema ? 'Valid JSON · matches the schema' : 'Valid JSON', problems: 0 };
}

export function openJsonEditor(o: JsonEditorOptions) {
  const schema = o.schema;
  const pretty = (text: string) => {
    const v = safeParse(text);
    return v === undefined ? text : JSON.stringify(v, null, 2);
  };
  const initial = o.value.trim() ? pretty(o.value) : '';

  const schemaLint = linter((view) => {
    const text = view.state.doc.toString();
    if (!text.trim()) return [];
    try {
      JSON.parse(text);
    } catch (e) {
      const m = /position (\d+)/.exec((e as Error).message);
      const at = m ? Math.min(Number(m[1]), text.length) : text.length;
      return [{ from: at, to: Math.min(at + 1, text.length), severity: 'error', message: (e as Error).message }];
    }
    if (!schema) return [];
    return validate(schema, JSON.parse(text)).map((p): Diagnostic => {
      const found = nodeAt(view.state, p.path);
      const target = (p.atName ? found?.name : found?.value) ?? found?.value;
      return {
        from: target?.from ?? 0,
        to: target?.to ?? Math.min(1, text.length),
        severity: 'error',
        message: p.message,
      };
    });
  });

  const hover = hoverTooltip((view, pos) => {
    if (!schema) return null;
    const node = syntaxTree(view.state).resolveInner(pos, -1);
    const name = node.name === 'PropertyName' ? node : null;
    if (!name) return null;
    const path = pathOf(name, view.state.doc.toString());
    const s = schemaAt(schema, path);
    return {
      pos: name.from,
      end: name.to,
      above: true,
      create: () => ({ dom: schemaCard(formatPath(path), s) }),
    };
  });

  function complete(ctx: CompletionContext): CompletionResult | null {
    if (!schema) return null;
    const doc = ctx.state.doc.toString();
    const node = syntaxTree(ctx.state).resolveInner(ctx.pos, -1);
    // A property name being typed, or an empty slot inside an object.
    const objectNode =
      node.name === 'PropertyName' ? node.parent?.parent :
      node.name === 'Object' ? node :
      node.name === '⚠' && node.parent?.name === 'Object' ? node.parent :
      node.name === 'String' && node.parent?.name === 'Object' ? node.parent : null;
    if (objectNode?.name === 'Object') {
      const s = schemaAt(schema, pathOf(objectNode, doc));
      if (!s?.properties) return null;
      const quoted = node.name === 'PropertyName' || node.name === 'String';
      const present = new Set<string>();
      for (let p = objectNode.firstChild; p; p = p.nextSibling) {
        const key = p.name === 'Property' && p.getChild('PropertyName');
        if (key && key !== node) present.add(safeParse(doc.slice(key.from, key.to)) as string);
      }
      return {
        from: quoted ? node.from : ctx.pos,
        to: quoted ? node.to : ctx.pos,
        validFor: /^"?\w*"?$/,
        options: Object.entries(s.properties)
          .filter(([k]) => !present.has(k))
          .map(([k, v]) => ({
            label: JSON.stringify(k),
            apply: `${JSON.stringify(k)}: ${JSON.stringify(v.default ?? skeleton(v))}`,
            detail: typeLabel(v),
            info: v.description,
            type: 'property',
          })),
      };
    }
    // A value: suggest enum members or true/false.
    const word = ctx.matchBefore(/[\w"]*/);
    const prop = node.parent?.name === 'Property' ? node.parent : node.name === 'Property' ? node : null;
    if (!prop || !word) return null;
    const s = schemaAt(schema, pathOf(prop, doc));
    const values = s?.enum ?? ([s?.type].flat().includes('boolean') ? [true, false] : null);
    if (!values) return null;
    return {
      from: word.from,
      options: values.map((v) => ({ label: JSON.stringify(v), type: 'constant' })),
    };
  }

  const status = el('p', { class: 'json-status', role: 'status' });
  const applyButton = el('button', { type: 'button', class: 'primary' }, o.submitLabel);
  const refresh = (text: string) => {
    const c = check(text, schema, Boolean(o.allowEmpty));
    status.textContent = c.message;
    status.className = 'json-status ' + (c.ok ? 'ok' : 'bad');
    applyButton.disabled = !c.ok;
  };

  const extensions: Extension[] = [
    lineNumbers(),
    highlightActiveLineGutter(),
    foldGutter(),
    lintGutter(),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion({ activateOnTyping: true, icons: false }),
    highlightActiveLine(),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab,
      { key: 'Mod-Enter', run: () => (applyButton.click(), true) },
    ]),
    json(),
    syntaxHighlighting(highlight),
    theme,
    schemaLint,
    hover,
    EditorState.tabSize.of(2),
    EditorView.updateListener.of((u) => u.docChanged && refresh(u.state.doc.toString())),
  ];
  if (schema) extensions.push(jsonLanguage.data.of({ autocomplete: complete }));

  const host = el('div', { class: 'json-editor-host' });
  // The admin CSP forbids <style> tags. In a shadow root CodeMirror uses constructed stylesheets instead.
  const shadow = host.attachShadow({ mode: 'open' });
  const view = new EditorView({ parent: shadow, root: shadow, state: EditorState.create({ doc: initial, extensions }) });
  const setText = (text: string) =>
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });

  const close = el('button', { type: 'button', class: 'ghost icon-only', 'aria-label': 'Close' }, '✕');
  const format = el('button', { type: 'button' }, 'Format');
  const fill = schema && el('button', { type: 'button', title: 'Add every documented field you left out, with its default' }, 'Fill defaults');
  const cancel = el('button', { type: 'button' }, 'Cancel');
  const dialog = el(
    'dialog',
    { class: 'json-dialog', 'aria-label': 'Edit ' + o.title },
    el(
      'header',
      { class: 'json-head' },
      el('div', {}, el('h2', {}, el('code', {}, o.title), o.kind && el('span', { class: 'badge muted' }, o.kind)),
        o.description && el('p', { class: 'hint' }, o.description)),
      close,
    ),
    el(
      'div',
      { class: 'json-body' + (schema ? '' : ' no-schema') },
      host,
      schema && el('aside', { class: 'json-fields', 'aria-label': 'Fields' }, el('h3', {}, 'Fields'), fieldTree(schema, [], (path) => {
        const found = nodeAt(view.state, path);
        const target = found?.name ?? found?.value;
        if (target) view.dispatch({ selection: { anchor: target.from, head: target.to }, scrollIntoView: true });
        view.focus();
      })),
    ),
    el('footer', { class: 'json-foot' }, status, el('div', { class: 'actions' }, format, fill, cancel, applyButton)),
  );

  let armed = false;
  const dirty = () => view.state.doc.toString() !== initial;
  const shut = () => {
    dialog.close();
    view.destroy();
    dialog.remove();
  };
  dialog.addEventListener('cancel', (e) => {
    if (dirty() && !armed) {
      e.preventDefault();
      armed = true;
      status.textContent = 'Unsaved changes · press Esc again or Cancel to discard';
      status.className = 'json-status bad';
    } else shut();
  });
  close.addEventListener('click', shut);
  cancel.addEventListener('click', shut);
  format.addEventListener('click', () => {
    const text = view.state.doc.toString();
    if (safeParse(text) !== undefined) setText(pretty(text));
  });
  fill?.addEventListener('click', () => {
    const text = view.state.doc.toString();
    const value = text.trim() ? safeParse(text) : {};
    if (value !== undefined) setText(JSON.stringify(fillDefaults(schema!, value), null, 2));
  });
  applyButton.addEventListener('click', () => {
    const text = view.state.doc.toString();
    if (!check(text, schema, Boolean(o.allowEmpty)).ok) return;
    const compact = text.trim() ? JSON.stringify(JSON.parse(text)) : '';
    shut();
    o.onApply(compact);
  });

  document.body.append(dialog);
  dialog.showModal();
  if (!initial && schema) {
    // Start a blank value from the documented example so the shape is visible at once.
    setText(JSON.stringify(skeleton(schema), null, 2));
    if (o.allowEmpty) status.textContent += ' · started from the documented example';
  } else refresh(initial);
  view.focus();
}

function schemaCard(path: string, s: JsonSchema | undefined) {
  return el(
    'div',
    { class: 'json-hover' },
    el('div', { class: 'json-hover-head' }, el('code', {}, path), s && el('span', { class: 'json-type' }, typeLabel(s))),
    s?.description ? el('p', {}, s.description) : el('p', { class: 'hint' }, s ? 'No description.' : 'Not in the schema.'),
    s && constraints(s).length ? el('small', {}, constraints(s).join(' · ')) : undefined,
  );
}

function fieldTree(schema: JsonSchema, path: Path, jump: (path: Path) => void): HTMLElement {
  const list = el('ul');
  const required = new Set(schema.required ?? []);
  for (const [name, s] of Object.entries(schema.properties ?? {})) {
    const here = [...path, name];
    const button = el('button', { type: 'button', class: 'json-field-name', title: 'Show in the editor' }, name);
    button.addEventListener('click', () => jump(here));
    list.append(
      el(
        'li',
        {},
        el('div', { class: 'json-field-head' }, button, el('span', { class: 'json-type' }, typeLabel(s)),
          required.has(name) && el('span', { class: 'json-req' }, 'required')),
        s.description && el('p', {}, s.description),
        constraints(s).length ? el('small', {}, constraints(s).join(' · ')) : undefined,
        s.properties && fieldTree(s, here, jump),
      ),
    );
  }
  if (!path.length && !list.children.length)
    list.append(el('li', {}, el('p', { class: 'hint' }, schema.description ?? 'The schema documents no fields.')));
  return list;
}
