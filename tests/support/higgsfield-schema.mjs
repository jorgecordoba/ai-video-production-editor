/** Checks a body against the trimmed copy of the schemas Higgsfield publishes. */
import { readFileSync } from 'node:fs';

const SCHEMAS = JSON.parse(readFileSync(new URL('../../src/services/__fixtures__/higgsfield-schemas.json', import.meta.url), 'utf8'));

const fits = (value, property) => {
  if (property.anyOf && !property.anyOf.some((each) => fits(value, each))) return false;
  const type = Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
  if (property.type && property.type !== type && !(property.type === 'number' && type === 'integer')) return false;
  if (property.enum && !property.enum.includes(value)) return false;
  if (Array.isArray(value)) return value.length >= (property.minItems ?? 0) && value.length <= (property.maxItems ?? Infinity);
  return typeof value !== 'number' || (value >= (property.minimum ?? -Infinity) && value <= (property.maximum ?? Infinity));
};

/** Unknown fields are an error also where the schema lets them through: they would do nothing. */
export const higgsfieldProblems = (path, body) => {
  const schema = SCHEMAS[path];
  if (!schema) return [`${path} is not a model of Higgsfield`];
  return [
    ...schema.required.filter((name) => !(name in body)).map((name) => `${name} is missing`),
    ...Object.entries(body).filter(([name, value]) => !schema.properties[name] || !fits(value, schema.properties[name])).map(([name, value]) => `${name}: ${JSON.stringify(value)}`),
  ];
};
