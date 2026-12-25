import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import sirv from 'sirv';

const serve = sirv(fileURLToPath(new URL('../dist/', import.meta.url)), { etag: true, single: true });
createServer(serve).listen(Number(process.env.PORT || 5193), '127.0.0.1');
