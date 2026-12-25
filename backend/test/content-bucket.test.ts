import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { contentBucket } from '../src/content/bucket';

test('S3 adapter uploads verified objects once and reads a signed byte range', async () => {
  const bytes = Buffer.from('event package bytes');
  const sha = createHash('sha256').update(bytes).digest('hex');
  const objects = new Map<string, Buffer>();
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    const path = req.url!.split('?')[0];
    calls.push(req.method!);
    assert.ok(req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 '));
    assert.equal(path, '/events/lte/v1/sha256/' + sha);
    if (req.method === 'PUT') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      objects.set(path, Buffer.concat(chunks));
      assert.equal(req.headers['x-amz-meta-sha256'], sha);
      res.writeHead(200).end();
    } else if (!objects.has(path)) res.writeHead(404).end();
    else if (req.method === 'HEAD') res.writeHead(200, {'content-length': bytes.length, 'x-amz-meta-sha256': sha}).end();
    else {
      assert.equal(req.headers.range, 'bytes=1-4');
      res.writeHead(206, {'content-range': 'bytes 1-4/' + bytes.length}).end(objects.get(path)!.subarray(1, 5));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bucket = contentBucket({LTE_BUCKET: 'events', LTE_BUCKET_ENDPOINT: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
    LTE_BUCKET_REGION:'auto', LTE_BUCKET_KEY:'fixture', LTE_BUCKET_SECRET:'fixture', LTE_BUCKET_PATH_STYLE:'true'})!;
  try {
    await bucket.put(sha, bytes);
    await bucket.put(sha, bytes);
    const data = await bucket.get(sha, 'bytes=1-4');
    assert.deepEqual(Buffer.from(await data.transformToByteArray()), bytes.subarray(1,5));
    assert.deepEqual(calls, ['HEAD','PUT','HEAD','GET']);
  } finally { bucket.close(); server.close(); }
});
