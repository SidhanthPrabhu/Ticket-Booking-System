# Retained pre-fix M5 evidence

These files are historical observations. They are excluded from the final-source M5 totals.

- `results.json`: 36 main load trials plus three normal-limiter mixed trials, their raw requests/database/wait/settlement/reconciliation files under `raw/`.
- `raw/limiter-disabled/failed-attempt.json.gz`: first 100-concurrent same-account burst, one 201, 48 unexpected 503 and 51 unexpected 500. It was rejected, released and reconciled before resetting the fixture.
- `fk-before.json`, `fk-before.log.gz`, `fk-barrier-trace.json`: deterministic two-process reproduction of FK key-share → buyer FOR UPDATE upgrade conflict; both 503. No elapsed sleep selects the interleaving.
- `pool-before.json` / log: exhausted pg pool returned 500 before timeout classification correction.
- `*.ts.txt`: source snapshots for the affected files and reproducing test/driver. Historical manifests keep their original repository paths; the `.txt` names are the preserved content mappings, not claims that the current paths still match them.
- `images.txt`, `image-source.sha256`, `measured-source.sha256`, `redis-execution-source.sha256`: measured image/source identities. Unchanged files can be obtained from the initial M4 Git revision plus the M5 sources; changed source snapshots are retained here.

The corrected image uses NO KEY UPDATE for buyer rows and maps acquisition timeout to dependency 503. Accepted allocation/contact/identity rules, pool/seat locks, decision clock, timeout budgets and simulator outcomes remain unchanged. Full regression/Chromium and the complete final matrix are repeated separately. Host/session conditions were uncontrolled: before/after rates are not a normalized causal speedup claim.
