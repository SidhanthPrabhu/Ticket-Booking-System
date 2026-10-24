"""Validate retained raw evidence and generate the reviewed M4 summary (stdlib only)."""
import collections
import gzip
import hashlib
import json
import math
import statistics
from pathlib import Path

root = Path('docs/testing/m4')
raw = root / 'raw'

def read_json(path):
    if path.suffix == '.gz':
        with gzip.open(path, 'rt') as stream:
            return json.load(stream)
    return json.loads(path.read_text())

def percentiles(values):
    values = sorted(values)
    return {name: values[max(0, math.ceil(p * len(values)) - 1)] if values else None
            for name, p in [('p50', .5), ('p95', .95), ('p99', .99), ('max', 1)]}

runs, groups = [], []
for profile in ['reads', 'mixed', 'contention']:
    for concurrency in [8, 32]:
        selected, samples = [], []
        for repetition in [1, 2, 3]:
            name = f'{profile}-c{concurrency}-r{repetition}'
            summary = read_json(raw / f'{name}.json')
            requests = read_json(raw / f'{name}-requests.json.gz')
            assert len(requests) == summary['requests']
            assert all(row['classification'] != 'system_error' for row in requests)
            assert not any(row['status'] == 0 or row['status'] >= 500 for row in requests)
            assert dict(collections.Counter(row['classification'] for row in requests)) == summary['classifications']
            for suffix in ['-reconciliation', '-warmup-reconciliation']:
                assert read_json(raw / f'{name}{suffix}.json') == {'consistent': True, 'violations': []}
            for key, value in percentiles([row['ms'] for row in requests]).items():
                assert value == summary['latency_ms'][key]
            assert summary['accepted_pending_checkouts'] == summary['confirmed_bookings_after_drain']
            selected.append(summary)
            samples.extend(requests)
        rates = [row['http_responses_per_second'] for row in selected]
        operation_samples = collections.defaultdict(list)
        for row in samples:
            operation_samples[f"{row['operation']}/{row['classification']}"].append(row['ms'])
        group = {
            'profile': profile, 'concurrency': concurrency, 'repetitions': 3,
            'http_responses_per_second': {'min': min(rates), 'median': statistics.median(rates), 'max': max(rates)},
            'requests': len(samples), 'pooled_latency_ms': percentiles([row['ms'] for row in samples]),
            'by_operation': {key: {'n': len(values), **percentiles(values)} for key, values in sorted(operation_samples.items())},
            'classifications': dict(collections.Counter(row['classification'] for row in samples)),
            'codes': dict(collections.Counter(row['code'] for row in samples if row['code'])),
            'successful_hold_allocations': sum(sum(value['n'] for key, value in row['by_operation'].items() if key in ['hold_seated/success', 'hold_standing/success']) for row in selected),
            'accepted_pending_checkouts': sum(row['accepted_pending_checkouts'] for row in selected),
            'confirmed_bookings_at_end_snapshots': sum(row['confirmed_bookings_during_window'] for row in selected),
            'confirmed_bookings_after_drain': sum(row['confirmed_bookings_after_drain'] for row in selected),
            'lock_samples': sum(row['lock_samples'] for row in selected),
            'samples_with_lock_waiters': sum(row['samples_with_lock_waiters'] for row in selected),
            'max_lock_waiters': max(row['max_lock_waiters'] for row in selected),
            'drain_seconds': [row['drain']['ms'] / 1000 for row in selected],
        }
        groups.append(group)
        runs.extend(selected)

recovery = []
for repetition in [1, 2, 3]:
    name = f'recovery-r{repetition}'
    row = read_json(raw / f'{name}.json')
    assert row['accepted_pending_checkouts'] == row['expired_bookings'] == row['completed_compensations'] == 32
    assert row['confirmed_bookings'] == 0
    for suffix in ['-reconciliation', '-worker-stopped-reconciliation']:
        assert read_json(raw / f'{name}{suffix}.json') == {'consistent': True, 'violations': []}
    enqueue = read_json(raw / f'{name}-enqueue-requests.json.gz')
    assert len(enqueue) == 96
    assert collections.Counter(sample['status'] for sample in enqueue) == {201: 64, 202: 32}
    assert all(sample['classification'] == 'success' for sample in enqueue)
    assert row['fixture']['ready_at'] > read_json(root / 'recovery-initial' / f'{name}-fixture.json')['ready_at']
    transitions = read_json(raw / f'{name}-transitions.json.gz')
    assert len(transitions) == 64
    assert sum(item['payment_status'] == 'SUCCEEDED' for item in transitions) == 32
    assert sum(item['compensation_state'] == 'COMPLETED' for item in transitions) == 32
    assert sum(item['booking_status'] == 'EXPIRED' for item in transitions) == 32
    active_ms = max(item['at_ms'] + item['ms'] for item in enqueue) - min(item['at_ms'] for item in enqueue)
    row['enqueue_http'] = {
        'model': 'finite burst: 64 parallel independent journeys, first 32 checkout after hold response, no retries',
        'requests': 96, 'active_elapsed_ms': active_ms,
        'http_responses_per_second': 96 / (active_ms / 1000),
        'latency_ms': percentiles([item['ms'] for item in enqueue]),
        'by_operation': {operation: {'n': sum(item['operation'] == operation for item in enqueue), **percentiles([item['ms'] for item in enqueue if item['operation'] == operation])}
                         for operation in ['hold_seated', 'hold_standing', 'checkout']},
    }
    recovery.append(row)

resources = collections.defaultdict(list)
resource_path = raw / 'container-stats.jsonl.gz'
if resource_path.exists():
    with gzip.open(resource_path, 'rt') as stream:
        for line in stream:
            for row in json.loads(line)['containers']:
                resources[row['Name']].append(float(row['CPUPerc'].rstrip('%')))

result = {
    'status': 'measurements validated; see report for closing verification',
    'baseline_git_head': '444cb6f6f40ef67739c9d90e357240e752299983',
    'source_manifest': 'm4-source.sha256', 'baseline_execution_manifest': 'm4/measured-source.sha256', 'environment': 'm4/environment.json',
    'groups': groups, 'runs': runs, 'recovery': recovery,
    'container_cpu_percent_during_entire_collection': {
        key: {'samples': len(values), 'min': min(values), 'mean': statistics.mean(values), 'max': max(values)}
        for key, values in sorted(resources.items())},
    'total_measured_http_requests': sum(row['requests'] for row in runs),
    'system_errors': 0, 'client_timeouts': 0,
    'load_run_reconciliations': 18, 'warmup_reconciliations': 18,
    'recovery_run_reconciliations': 3, 'worker_stopped_reconciliations': 3,
}
Path('docs/testing/m4-results.json').write_text(json.dumps(result, indent=2) + '\n')
lines = [
    '| Workload | Concurrency | HTTP responses/s min–max (median) | Pooled p50 / p95 / p99 ms | Expected conflicts | Accepted pending / confirmed after drain |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
]
for row in groups:
    rate, latency = row['http_responses_per_second'], row['pooled_latency_ms']
    lines.append(f"| {row['profile']} | {row['concurrency']} | {rate['min']:.1f}–{rate['max']:.1f} ({rate['median']:.1f}) | {latency['p50']:.1f} / {latency['p95']:.1f} / {latency['p99']:.1f} | {row['classifications'].get('business_conflict', 0):,} | {row['accepted_pending_checkouts']:,} / {row['confirmed_bookings_after_drain']:,} |")
(root / 'results-table.md').write_text('\n'.join(lines) + '\n')
print('\n'.join(lines))
print('Validated HTTP requests:', result['total_measured_http_requests'])
