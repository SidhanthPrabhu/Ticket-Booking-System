"""Read-only verification of delivered/measurement source and retained evidence hashes."""
import hashlib
import json
from pathlib import Path


def verify(path, mapping=None):
    count = 0
    for line in Path(path).read_text().splitlines():
        expected, name = line.split('  ', 1)
        actual = Path((mapping or {}).get(name, name))
        assert hashlib.sha256(actual.read_bytes()).hexdigest() == expected, (path, name)
        count += 1
    return count


metadata = json.loads(Path('docs/testing/m5/environment.json').read_text())
checks = {
    'delivered_source_files': verify('docs/testing/m5-source.sha256'),
    'measured_source_files': verify('docs/testing/m5/measured-source.sha256', metadata['measured_to_current_mapping']),
    'retained_evidence_files': verify('docs/testing/m5-evidence.sha256'),
}
assert Path('docs/testing/m5/measured-compiled.sha256').read_bytes() == Path('docs/testing/m5/release-compiled.sha256').read_bytes()
checks['measured_release_server_js_identical'] = True
print(json.dumps(checks))
