/**
 * The JSON Schema subset the admin uses to document remote config values. The server enforces it on save
 * and the dashboard's JSON editor (bundled from `editor/`) uses the same checks for live hints.
 * Unknown keywords are ignored, so a schema exported from Zod (`z.toJSONSchema`) works as is.
 */
export type JsonSchema = {
  type?: SchemaType | SchemaType[];
  title?: string;
  description?: string;
  default?: unknown;
  examples?: unknown[];
  enum?: unknown[];
  const?: unknown;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
};
type SchemaType = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
export type Path = (string | number)[];
export interface SchemaProblem {
  path: Path;
  message: string;
  /** The problem is a field the schema does not know; the editor marks its name instead of its value. */
  atName?: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
function typeOf(v: unknown): SchemaType {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v as SchemaType;
}
export const typeLabel = (s: JsonSchema) =>
  s.enum ? s.enum.map((v) => JSON.stringify(v)).join(' | ') : [s.type ?? 'any'].flat().join(' | ');

/** Why a schema cannot be used, or null. */
export function schemaProblem(schema: unknown): string | null {
  if (!isObject(schema)) return 'A schema is a JSON object.';
  const visit = (s: unknown, where: string): string | null => {
    if (!isObject(s)) return `${where} must be an object.`;
    if (s.properties !== undefined) {
      if (!isObject(s.properties)) return `${where}.properties must be an object.`;
      for (const [k, v] of Object.entries(s.properties)) {
        const p = visit(v, `${where}.properties.${k}`);
        if (p) return p;
      }
    }
    if (s.items !== undefined) return visit(s.items, `${where}.items`);
    if (s.pattern !== undefined)
      try {
        new RegExp(String(s.pattern));
      } catch {
        return `${where}.pattern is not a valid regular expression.`;
      }
    return null;
  };
  return visit(schema, 'schema');
}

/** Every way `value` breaks `schema`, with the path to the offending part. */
export function validate(schema: JsonSchema, value: unknown, path: Path = []): SchemaProblem[] {
  const out: SchemaProblem[] = [];
  const at = (message: string) => out.push({ path, message });
  const actual = typeOf(value);
  if (schema.type) {
    const allowed = [schema.type].flat();
    if (!allowed.includes(actual) && !(actual === 'integer' && allowed.includes('number')))
      return [{ path, message: `Expected ${allowed.join(' or ')}, got ${actual === 'integer' ? 'number' : actual}.` }];
  }
  if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value))
    at(`Must be ${JSON.stringify(schema.const)}.`);
  if (schema.enum && !schema.enum.some((v) => JSON.stringify(v) === JSON.stringify(value)))
    at(`Must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}.`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) at(`Must be at least ${schema.minimum}.`);
    if (schema.maximum !== undefined && value > schema.maximum) at(`Must be at most ${schema.maximum}.`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum)
      at(`Must be greater than ${schema.exclusiveMinimum}.`);
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum)
      at(`Must be less than ${schema.exclusiveMaximum}.`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength)
      at(`Must have at least ${schema.minLength} characters.`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      at(`Must have at most ${schema.maxLength} characters.`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value))
      at(`Must match ${schema.pattern}.`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) at(`Needs at least ${schema.minItems} items.`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) at(`Allows at most ${schema.maxItems} items.`);
    if (schema.items) value.forEach((item, i) => out.push(...validate(schema.items!, item, [...path, i])));
  }
  if (isObject(value)) {
    for (const key of schema.required ?? [])
      if (!Object.hasOwn(value, key)) at(`Missing required field "${key}".`);
    const props = schema.properties ?? {};
    for (const [key, item] of Object.entries(value)) {
      const child = Object.hasOwn(props, key) ? props[key] : undefined;
      if (child) out.push(...validate(child, item, [...path, key]));
      else if (schema.additionalProperties === false)
        out.push({ path: [...path, key], message: `Unknown field "${key}".`, atName: true });
      else if (isObject(schema.additionalProperties))
        out.push(...validate(schema.additionalProperties, item, [...path, key]));
    }
  }
  return out;
}

/** The schema that describes the value at `path`, if any. */
export function schemaAt(schema: JsonSchema | undefined, path: Path): JsonSchema | undefined {
  let s = schema;
  for (const part of path) {
    if (!s) return;
    if (typeof part === 'number') s = s.items;
    else
      s = s.properties && Object.hasOwn(s.properties, part)
        ? s.properties[part]
        : isObject(s.additionalProperties) ? s.additionalProperties : undefined;
  }
  return s;
}

/** A value built from the schema's defaults, used to start an empty editor. */
export function skeleton(schema: JsonSchema): unknown {
  if (schema.examples?.length) return schema.examples[0];
  if (schema.default !== undefined) return schema.default;
  if (schema.properties)
    return Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, skeleton(v)]));
  const type = [schema.type].flat()[0];
  return type === 'array' ? [] : type === 'boolean' ? false : type === 'number' || type === 'integer' ? 0 :
    type === 'string' ? '' : type === 'null' ? null : {};
}

/** Adds every documented field that `value` leaves out, using its default; keeps what is there. */
export function fillDefaults(schema: JsonSchema, value: unknown): unknown {
  if (!isObject(value) || !schema.properties) return value;
  const out: Record<string, unknown> = { ...value };
  for (const [k, s] of Object.entries(schema.properties))
    out[k] = Object.hasOwn(value, k) ? fillDefaults(s, value[k]) : skeletonFromDefaults(s);
  return out;
}
function skeletonFromDefaults(s: JsonSchema): unknown {
  if (s.default !== undefined) return s.default;
  if (s.properties) return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, skeletonFromDefaults(v)]));
  return skeleton(s);
}

export const formatPath = (path: Path) =>
  path.length ? path.map((p, i) => (typeof p === 'number' ? `[${p}]` : (i ? '.' : '') + p)).join('') : 'value';
