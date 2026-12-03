import { readFileSync } from 'node:fs';

/**
 * DOES A VALUE FIT A SCHEMA OF THE API SPEC (openapi/playerz-v1.json)?
 *
 * The coverage guardrail cannot hold the schemas to the DTOs, which are
 * TypeScript interfaces. Where what a route serves is DATA (the drills are
 * files, served as they are), a test can hold the real thing to the schema
 * the iOS client is generated from: a required field the data lacks, a value
 * outside an enum or a wrong type is a decoding failure on the phone.
 *
 * The subset of JSON Schema the spec's plain-data schemas use: `$ref` (to
 * `#/components/schemas/…`), `type` (one or a list, `null` included), `enum`,
 * `properties`, `required`, `items`, `minItems`, `maxItems`, `minimum`,
 * `maximum`, `exclusiveMinimum`, `minLength`, `maxLength`, `pattern`.
 * Stricter than JSON Schema in one way, on purpose: unless the schema allows
 * more properties, a property it does not list is a problem, because a client
 * generated from the spec never sees it.
 */

type Schema = Record<string, unknown>;

export interface Spec {
  components: { schemas: Record<string, Schema> };
}

export function readSpec(): Spec {
  return JSON.parse(readFileSync('openapi/playerz-v1.json', 'utf8')) as Spec;
}

/** A JSON value's type as JSON Schema names it. */
function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

/** Where `value` breaks `schema`, as sentences naming the path; empty when it fits. */
export function specProblems(spec: Spec, schema: Schema, value: unknown, where = '$'): string[] {
  if (typeof schema.$ref === 'string') {
    const name = schema.$ref.replace(/^#\/components\/schemas\//, '');
    const target = spec.components.schemas[name];
    if (!target) return [`${where}: ${schema.$ref} points at nothing`];
    return specProblems(spec, target, value, where);
  }

  const type = typeOf(value);
  if (schema.type !== undefined) {
    const types = (Array.isArray(schema.type) ? schema.type : [schema.type]) as string[];
    const fits = types.some((t) => t === type || (t === 'number' && type === 'integer'));
    if (!fits) return [`${where} is ${type}, not ${types.join(' or ')}`];
  }

  const problems: string[] = [];
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    problems.push(`${where} is ${JSON.stringify(value)}, not one of ${schema.enum.join(', ')}`);
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      problems.push(`${where} is ${value}, below ${schema.minimum}`);
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      problems.push(`${where} is ${value}, above ${schema.maximum}`);
    }
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
      problems.push(`${where} is ${value}, not above ${schema.exclusiveMinimum}`);
    }
  }
  if (typeof value === 'string') {
    const length = [...value].length;
    if (typeof schema.maxLength === 'number' && length > schema.maxLength) {
      problems.push(`${where} is ${length} characters, more than ${schema.maxLength}`);
    }
    if (typeof schema.minLength === 'number' && length < schema.minLength) {
      problems.push(`${where} is ${length} characters, fewer than ${schema.minLength}`);
    }
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(value)) {
      problems.push(`${where} does not match ${schema.pattern}`);
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      problems.push(`${where} holds ${value.length}, fewer than ${schema.minItems}`);
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      problems.push(`${where} holds ${value.length}, more than ${schema.maxItems}`);
    }
    const items = schema.items as Schema | undefined;
    if (items) {
      value.forEach((v, i) => problems.push(...specProblems(spec, items, v, `${where}[${i}]`)));
    }
  }
  if (type === 'object') {
    const object = value as Record<string, unknown>;
    const properties = (schema.properties ?? {}) as Record<string, Schema>;
    for (const name of (schema.required ?? []) as string[]) {
      if (!(name in object)) problems.push(`${where}.${name} is required but missing`);
    }
    const open = schema.additionalProperties !== undefined && schema.additionalProperties !== false;
    for (const [name, v] of Object.entries(object)) {
      const property = properties[name];
      if (property) problems.push(...specProblems(spec, property, v, `${where}.${name}`));
      else if (!open) problems.push(`${where}.${name} is not in the schema`);
    }
  }
  return problems;
}
