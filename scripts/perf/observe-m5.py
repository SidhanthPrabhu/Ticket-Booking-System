"""Retain timestamped Docker resource counters until artifacts/m5/observer.stop exists."""
import datetime
import json
import subprocess
import time
from pathlib import Path

output = Path('docs/testing/m5/raw/container-stats.jsonl')
with output.open('w') as stream:
    while not Path('artifacts/m5/observer.stop').exists():
        started = time.monotonic()
        result = subprocess.run(
            ['docker', 'stats', '--no-stream', '--format', '{{json .}}'],
            capture_output=True, text=True, check=True,
        )
        rows = [json.loads(line) for line in result.stdout.splitlines() if line]
        stream.write(json.dumps({
            'at_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'sampling_ms': (time.monotonic() - started) * 1000,
            'containers': [r for r in rows if r['Name'].startswith('ticketflow-m5-')],
        }) + '\n')
        stream.flush()
        time.sleep(2)
