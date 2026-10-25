"""Validate retained raw M5 samples independently and write descriptive summaries."""
import collections
import gzip
import json
import math
import statistics
import sys
from pathlib import Path

root = Path('docs/testing/m5/raw')

def load(path):
    return json.loads(gzip.decompress(path.read_bytes()) if path.suffix == '.gz' else path.read_bytes())

def percentiles(values):
    values = sorted(values)
    return {name: values[max(0, math.ceil(p * len(values)) - 1)] if values else None
            for name, p in [('p50', .5), ('p95', .95), ('p99', .99), ('max', 1)]}

runs = []
for path in sorted(root.glob('*/*-c*-r[123].json')):
    summary = load(path)
    if 'admission_ms' not in summary:
        continue
    samples = load(path.with_name(path.stem + '-requests.json.gz'))
    assert len(samples) == summary['requests'], path
    assert dict(collections.Counter(s['classification'] for s in samples)) == summary['classifications'], path
    assert not summary['classifications'].get('system_error', 0), path
    assert not any(s['status'] >= 500 or s['code'] == 'CLIENT_TIMEOUT' for s in samples), path
    for key, value in percentiles([s['ms'] for s in samples]).items():
        assert summary['latency_ms'][key] == value, (path, key)
    operations = collections.defaultdict(list)
    for sample in samples:
        operations[sample['operation'] + '/' + sample['classification']].append(sample['ms'])
    for key, values in operations.items():
        assert summary['by_operation'][key]['n'] == len(values)
        for p, value in percentiles(values).items():
            assert summary['by_operation'][key][p] == value
    expected_instances = {'api-a'} if summary['cohort'] == 'single' else {'api-a', 'api-b'}
    assert set(s['instance'] for s in samples) == expected_instances, path
    counts = collections.Counter(s['instance'] for s in samples)
    assert max(counts.values()) - min(counts.values()) <= 1, path
    assert dict(counts) == summary['instance_counts'], path
    for suffix in ['-reconciliation.json', '-warmup-reconciliation.json']:
        result = load(path.with_name(path.stem + suffix))
        assert result['consistent'] and not result['violations'], path
    assert summary['accepted_pending_checkouts'] == summary['confirmed_bookings_after_drain'], path
    settlement = load(path.with_name(path.stem + '-settlement.json.gz'))
    assert len(settlement) == summary['accepted_pending_checkouts'], path
    assert all(row['confirmed_at'] for row in settlement), path
    assert len(load(path.with_name(path.stem + '-database.json.gz'))['samples']) == summary['lock_samples'], path
    runs.append(summary)

groups = []
for cohort, profile in sorted({(r['cohort'], r['profile']) for r in runs}):
    items = [r for r in runs if (r['cohort'], r['profile']) == (cohort, profile)]
    pooled = [s for r in items for s in load(root / cohort / (r['name'] + '-requests.json.gz'))]
    groups.append({
        'cohort': cohort, 'profile': profile, 'repetitions': len(items),
        'rps': {'min': min(r['http_responses_per_second'] for r in items),
                'median': statistics.median(r['http_responses_per_second'] for r in items),
                'max': max(r['http_responses_per_second'] for r in items)},
        'pooled_latency_ms': percentiles([s['ms'] for s in pooled]),
        'classifications': dict(collections.Counter(s['classification'] for s in pooled)),
        'hold_allocations': sum(s['status'] == 201 and s['operation'].startswith('hold_') for s in pooled),
        'accepted_pending': sum(r['accepted_pending_checkouts'] for r in items),
        'confirmed_at_end': sum(r['confirmed_bookings_during_window'] for r in items),
        'confirmed_after_drain': sum(r['confirmed_bookings_after_drain'] for r in items),
        'cache': dict(collections.Counter(s['cache'] for s in pooled if s['cache'] is not None)),
        'drain_ms': [r['drain']['ms'] for r in items],
    })

limiter = []
for path in sorted(root.glob('limiter-*/limiter-r[123].json')):
    item = load(path)
    samples = load(path.with_name(path.stem + '-requests.json.gz'))
    burst = [s for s in samples if s['operation'] == 'burst']
    assert len(burst) == item['requests'] == 100
    assert not item['outcomes']['system_error']
    assert item['outcomes']['success'] == 1
    for outcome, n in item['outcomes'].items():
        assert sum(s['classification'] == outcome for s in burst) == n
    assert collections.Counter(s['instance'] for s in burst) == {'api-a': 50, 'api-b': 50}
    result = load(path.with_name(path.stem + '-reconciliation.json'))
    assert result['consistent'] and not result['violations']
    limiter.append(item)

recovery = []
for path in sorted(root.glob('both-outage/recovery-r[123].json')):
    item = load(path)
    assert item['expired_bookings'] == item['completed_compensations'] == 32
    assert item['confirmed_bookings'] == 0
    samples = load(path.with_name(path.stem + '-enqueue-requests.json.gz'))
    assert len(samples) == 96 and all(s['classification'] == 'success' for s in samples)
    for suffix in ['-reconciliation.json', '-worker-stopped-reconciliation.json']:
        result = load(path.with_name(path.stem + suffix))
        assert result['consistent'] and not result['violations']
    recovery.append(item)

complete = '--complete' in sys.argv
if complete:
    expected = {(c, p, 32, i) for c in ['single', 'dual-equal', 'dual-added', 'cache']
                for p in ['reads', 'mixed', 'contention'] for i in [1, 2, 3]}
    expected |= {('limiter-normal', 'mixed', 32, i) for i in [1, 2, 3]}
    expected |= {('cache-outage', p, 32, i) for p in ['reads', 'mixed'] for i in [1, 2, 3]}
    assert {(r['cohort'], r['profile'], r['concurrency'], r['repetition']) for r in runs} == expected
    assert len(runs) == 45 and len(limiter) == 12 and len(recovery) == 3
    assert {(r['cohort'], r['repetition']) for r in limiter} == {
        ('limiter-' + phase, i) for phase in ['disabled', 'enabled', 'outage', 'recovered'] for i in [1, 2, 3]}
    for r in limiter:
        if r['cohort'] in ['limiter-enabled', 'limiter-recovered']:
            probe = r['shared_budget_probe']
            assert probe['counter'] == '12' and 0 < probe['ttl_ms'] <= 10000
            assert [p['status'] for p in probe['requests']] == [201] + [409] * 9 + [429] * 2
            assert r['limiter_counts']['allowed'] <= 10
            assert 90 - r['limiter_counts']['fail-open'] <= r['outcomes']['rate_limited'] <= 90
        if r['cohort'] == 'limiter-outage':
            assert r['limiter_counts']['fail-open'] == 100
    for name in ['cache-checks/cache-checks.json', 'cache-recovered/cache-checks.json',
                 'both-outage/outage-checks.json', 'multi-final/multi-correctness.json',
                 'cross-instance-login.json']:
        item = load(root / name)
        assert item['checks'] and item['reconciliation']['consistent']
    for phase in ['warm', 'outage', 'recovered']:
        samples = load(root / ('cache-reconnect-' + phase + '.json'))['samples']
        assert len(samples) == 8 and all(s['status'] == 200 for s in samples)
        assert {s['instance'] for s in samples} == {'api-a', 'api-b'}
        if phase == 'outage': assert all(s['cache'] == 'bypass' for s in samples)
        else: assert any(s['cache'] == 'hit' for s in samples)
    assert Path('docs/testing/m5/reconnect-api-ids.txt').read_text() == Path('docs/testing/m5/reconnect-before-api-ids.txt').read_text()

result = {'status': 'complete matrix and raw evidence validated' if complete else 'validated executed files; completeness reviewed separately', 'runs': runs,
          'groups': groups, 'limiter': limiter, 'recovery': recovery,
          'load_requests': sum(r['requests'] for r in runs),
          'load_system_errors': sum(r['classifications'].get('system_error', 0) for r in runs),
          'accepted_pending': sum(r['accepted_pending_checkouts'] for r in runs),
          'confirmed_at_end': sum(r['confirmed_bookings_during_window'] for r in runs),
          'confirmed_after_drain': sum(r['confirmed_bookings_after_drain'] for r in runs)}
Path('docs/testing/m5-results.json').write_text(json.dumps(result, indent=2) + '\n')
lines = ['| Cohort | Profile | Trials | HTTP/s min–max (median) | Pooled p95 ms | Conflicts | Allocations | Pending / confirmed at end / after drain |',
         '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |']
for g in groups:
    r = g['rps']
    lines.append(f"| {g['cohort']} | {g['profile']} | {g['repetitions']} | {r['min']:.1f}–{r['max']:.1f} ({r['median']:.1f}) | {g['pooled_latency_ms']['p95']:.1f} | {g['classifications'].get('business_conflict', 0)} | {g['hold_allocations']} | {g['accepted_pending']} / {g['confirmed_at_end']} / {g['confirmed_after_drain']} |")
Path('docs/testing/m5/results-table.md').write_text('\n'.join(lines) + '\n')
print(json.dumps({k: result[k] for k in ['load_requests', 'load_system_errors', 'accepted_pending', 'confirmed_at_end', 'confirmed_after_drain']}))
print(f'Validated {len(runs)} load, {len(limiter)} limiter and {len(recovery)} recovery trials')
