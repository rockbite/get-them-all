import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { assertPerformanceEnvironment } from './guard';

assertPerformanceEnvironment(process.env);
const app = 'com.rockbite.getthemout';
// Private validator double for the isolated runner. Only synthetic proof strings are accepted.
createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/healthz') {
    res.end('{"ok":true}');
    return;
  }
  if (req.url !== '/api/v1/verify' || req.method !== 'POST') {
    res.writeHead(404).end('{}');
    return;
  }
  try {
    let data = '';
    for await (const chunk of req) {
      data += chunk;
      if (data.length > 2048) {
        res.writeHead(413).end('{}');
        return;
      }
    }
    const proof = JSON.parse(data);
    if (
      req.headers['x-game-client-id'] !== app ||
      proof.productId !== app + '.no_ads' ||
      proof.packageName !== app ||
      proof.platform !== 'GOOGLE' ||
      !/^et-perf-receipt-perf[a-f0-9]{12}-\d+$/.test(proof.purchaseToken)
    ) {
      res.writeHead(401).end('{"error":"Invalid Purchase"}');
      return;
    }
    await delay(75);
    res.end(JSON.stringify({ success: true, transactionId: proof.purchaseToken }));
  } catch {
    res.writeHead(400).end('{}');
  }
}).listen(Number(process.env.PORT ?? 8080), '::');
