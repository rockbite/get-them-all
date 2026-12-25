import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const target = JSON.parse(await readFile(path.join(root, 'backend/perf/remote/target.json'), 'utf8'));
const archive = path.join(root, 'docs/lte/performance/remote');
const env = { ...process.env, RAILWAY_CALLER: 'skill:use-railway@1.8.0', RAILWAY_AGENT_SESSION: 'et-perf-' + Date.now() };
const ssh = ['ssh', '-p', target.projectId, '-e', target.environmentId, '-s', target.runnerServiceId, '--'];
function railway(args, stream = false) {
  return new Promise((resolve, reject) => {
    const child = spawn('railway', args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', bytes => { stdout += bytes; if (stream) process.stdout.write(bytes); });
    child.stderr.on('data', bytes => { stderr += bytes; if (stream) process.stderr.write(bytes); });
    child.on('error', reject); child.on('exit', code => resolve({ code, stdout, stderr }));
  });
}
const parse = text => JSON.parse(text.slice(text.indexOf('{')));
const csv = rows => rows.map(row => row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\n') + '\n';
async function collect(id) {
  if (!/^perf[a-f0-9]{12}$/.test(id)) throw Error('Invalid run ID');
  const result = await railway([...ssh, 'node', '-e', `const fs=require('fs');const dir='/results/${id}/';console.log(JSON.stringify({report:fs.readFileSync(dir+'report.json','utf8'),timeseries:fs.readFileSync(dir+'requests-timeseries.jsonl','utf8')}))`]);
  if (result.code) throw Error('Could not collect run: ' + result.stderr);
  const files = parse(result.stdout), report = JSON.parse(files.report), dir = path.join(archive, id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'report.json'), files.report);
  await writeFile(path.join(dir, 'requests-timeseries.jsonl'), files.timeseries);
  const rows = [['runId', 'scenario', 'phase', 'startedAt', 'endedAt', 'offeredOperationsPerSecond', 'route', 'requests', 'p50Ms', 'p95Ms', 'p99Ms', 'failed', 'bytes', 'droppedOperations', 'passed']];
  for (const [i, phase] of report.phases.entries()) for (const [route, stats] of Object.entries(phase.routes)) {
    rows.push([id, report.options.scenario, i, phase.startedAt, phase.endedAt, phase.rate, route, stats.count,
      stats.p50Ms, stats.p95Ms, stats.p99Ms, stats.failed, stats.bytes, phase.dropped, phase.passed]);
  }
  await writeFile(path.join(dir, 'routes.csv'), csv(rows));
  const stages = [['runId', 'scenario', 'phase', 'startedAt', 'endedAt', 'offeredOperationsPerSecond', 'actualOperationsPerSecond', 'scheduled', 'completed', 'httpRequests', 'dropped', 'failures', 'scheduledP95Ms', 'peakInflight', 'passed']];
  for (const [i, phase] of report.phases.entries()) stages.push([id, report.options.scenario, i, phase.startedAt, phase.endedAt,
    phase.rate, phase.operationsPerSecond, phase.scheduled, phase.completed, phase.httpRequests, phase.dropped,
    phase.failures, phase.scheduledP95Ms, phase.peakInflight, phase.passed]);
  await writeFile(path.join(dir, 'phases.csv'), csv(stages));
  const query = `query($project:String!,$env:String!,$start:DateTime!,$end:DateTime!){metrics(projectId:$project,environmentId:$env,
    startDate:$start,endDate:$end,sampleRateSeconds:60,averagingWindowSeconds:60,groupBy:[SERVICE_ID],
    measurements:[CPU_USAGE,CPU_LIMIT,MEMORY_USAGE_GB,MEMORY_LIMIT_GB,DISK_USAGE_GB,NETWORK_RX_GB,NETWORK_TX_GB]){
      measurement tags{serviceId deploymentId region} values{ts value}}}`;
  const metrics = await railway(['api', query, '--variables', JSON.stringify({ project: target.projectId, env: target.environmentId,
    start: new Date(Math.floor(Date.parse(report.startedAt) / 60000) * 60000).toISOString(),
    end: new Date(Math.ceil(Date.parse(report.updatedAt) / 60000) * 60000).toISOString() })]);
  const infrastructure = metrics.code ? { collectionError: metrics.stderr, details: metrics.stdout, collectedAt: new Date().toISOString() }
    : { ...parse(metrics.stdout), collectedAt: new Date().toISOString(), sampleRateSeconds: 60, averagingWindowSeconds: 60 };
  await writeFile(path.join(dir, 'infrastructure.json'), JSON.stringify(infrastructure, null, 2));
  const series = infrastructure.data?.metrics ?? infrastructure.metrics ?? [];
  const infraRows = [['serviceId', 'measurement', 'timestampUnixSeconds', 'value']];
  for (const metric of series) for (const point of metric.values) infraRows.push([metric.tags.serviceId, metric.measurement, point.ts, point.value]);
  await writeFile(path.join(dir, 'infrastructure.csv'), csv(infraRows));
  const index = [];
  for (const entry of await readdir(archive, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^perf[a-f0-9]{12}$/.test(entry.name)) continue;
    const r = JSON.parse(await readFile(path.join(archive, entry.name, 'report.json'), 'utf8'));
    index.push({ runId: r.runId, startedAt: r.startedAt, scenario: r.options.scenario, status: r.status,
      rates: r.phases.map(p => p.rate), players: r.options.players, secondsPerStage: r.options.seconds,
      report: entry.name + '/report.json' });
  }
  index.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  await writeFile(path.join(archive, 'index.json'), JSON.stringify({ schemaVersion: 1, runs: index }, null, 2));
  console.log('Archived:', dir);
  if (metrics.code || !series.some(s => s.values.length)) console.warn('Infrastructure metrics are unavailable or not ingested yet; repeat collect for this run later.');
}
const [command = 'help', ...args] = process.argv.slice(2);
if (command === 'run') {
  const result = await railway([...ssh, 'node', '--import', 'tsx', 'perf/remote/run.ts', ...args], true);
  const event = result.stdout.split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }).find(e => e.event === 'seeded');
  if (event) await collect(event.runId);
  process.exitCode = result.code ?? 1;
} else if (command === 'collect') await collect(args[0]);
else if (command === 'status') {
  const result = await railway(['service', 'list', '--project', target.projectId, '--environment', target.environmentId, '--json'], true);
  process.exitCode = result.code ?? 1;
} else {
  console.log('Usage: node tools/perf/railway.mjs run --scenario lte-mixed --rates 25,50,100 --seconds 120 --players 20000\n       node tools/perf/railway.mjs collect <runId>\n       node tools/perf/railway.mjs status');
}
