/** Model keys double as filenames within their immutable skin version. */
export function skinAssetFilename(key: string) {
  if (key === 'behavior') return 'behavior.mjs';
  if (key === 'header' || key === 'icon' || key === 'action-art' || key === 'action-icon') return key + '.webp';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) throw Error('Invalid skin asset key: ' + key);
  return key + '.glb';
}

export function skinAssetMime(file: string) {
  if (file.endsWith('.mjs')) return 'text/javascript';
  return file.endsWith('.glb') ? 'model/gltf-binary' : 'image/webp';
}
