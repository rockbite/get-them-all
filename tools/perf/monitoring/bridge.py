"""Forward aggregate samples from the fixed performance runner into the local collector."""
import json
import os
from pathlib import Path
import subprocess
import time

source = Path(__file__).with_name('sample.cjs').read_text()
dest = Path.home() / '.local/share/et-perf-monitor/samples'
dest.mkdir(parents=True, exist_ok=True)
target = json.loads((Path(__file__).resolve().parents[3] / 'backend/perf/remote/target.json').read_text())
command = ['railway', 'ssh', '-p', target['projectId'], '-e', target['environmentId'],
           '-s', target['runnerServiceId'], '--', 'node', '-e', source]
while True:
    with subprocess.Popen(command, stdout=subprocess.PIPE, text=True) as proc:
        for line in proc.stdout:
            if not line.startswith('{'):
                continue
            sample = json.loads(line)
            for service in ['postgres','redis']:
                tmp = dest / (service + '.tmp')
                tmp.write_text('\n'.join(sample[service])+'\n')
                os.replace(tmp, dest/service)
    time.sleep(3)
