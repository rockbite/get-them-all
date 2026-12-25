import { createHash } from 'node:crypto';
export function normalizeMutationSource(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 64 * 1024 || !value.trim() || value.includes('\0'))
    throw Error('A mutation must contain 1–65,536 bytes of JavaScript.');
  const source = value.replace(/\r\n?/g, '\n').trim() + '\n';
  return { source, sourceHash: createHash('sha256').update(source).digest('hex') };
}
export function validateMutationMetadata(value) {
  if (!value || value.apiVersion !== 1 || typeof value.key !== 'string' || !/^[a-z][a-z0-9-]{1,62}$/.test(value.key) ||
    typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100 ||
    typeof value.description !== 'string' || value.description.length > 2000 ||
    Object.keys(value).sort().join() !== 'apiVersion,description,key,name') throw Error('Invalid mutation metadata.');
  return value;
}
