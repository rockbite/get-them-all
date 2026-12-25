/** The server accepts one inclusive byte interval over the uncompressed object. */
export function byteRange(value: string, total: number) {
  const match = /^bytes=(\d+)-(\d+)$/.exec(value);
  if (!match) return;
  const start = Number(match[1]), end = Math.min(total - 1, Number(match[2]));
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) return;
  return { start, end, header: 'bytes ' + start + '-' + end + '/' + total };
}
