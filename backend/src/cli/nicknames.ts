import { readConfig } from '../config';
import { runNicknameRollout } from '../players/nicknameRollout';

if (process.argv.length > 2) throw Error('Run nicknames.ts without arguments. The database stores the checkpoint.');
const ready = await runNicknameRollout(readConfig(process.env).databaseUrl, new AbortController().signal);
if (!ready) throw Error('Player lookup rollout already running on another connection');
console.log('Player lookup backfill and indexes ready');
