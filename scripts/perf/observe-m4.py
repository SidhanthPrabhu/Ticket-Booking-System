"""Sample Docker counters without recording environment/secrets. Stop with Ctrl-C."""
import datetime
import json
import subprocess
import time
from pathlib import Path

output = Path('artifacts/m4/container-stats.jsonl')
with output.open('w') as stream:
    try:
        while True:
            started = time.monotonic()
            result = subprocess.run(
                ['docker', 'stats', '--no-stream', '--format', '{{json .}}'],
                capture_output=True, text=True, check=True,
            )
            stamp = datetime.datetime.now(datetime.timezone.utc).isoformat()
            rows = [json.loads(line) for line in result.stdout.splitlines() if line]
            stream.write(json.dumps({'at_utc': stamp, 'sampling_ms': (time.monotonic() - started) * 1000,
                                     'containers': [row for row in rows if row['Name'].startswith('ticketflow-m4-')]}) + '\n')
            stream.flush()
            time.sleep(2)
    except KeyboardInterrupt:
        pass
