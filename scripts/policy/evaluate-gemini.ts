import { readFile, writeFile, open, rename, mkdir, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  GeminiPolicyGenerator,
  GEMINI_MODEL,
  promptVersion,
} from '../../apps/api/src/policy-generation';
import { canonical, sha256 } from '../../apps/api/src/policy-artifacts';

// Operator-only, public/synthetic evaluation. Lock and reservations survive restart
// under ignored artifacts; never reset automatically after failure.
async function main() {
  const split = process.argv[2],
    free = process.argv.includes('--free-tier-confirmed');
  const reviewEach = process.argv.includes('--review-each');
  const version = 'v8';
  const roundArg = process.argv.find((a) => a.startsWith('--round='));
  const selectedRound = roundArg ? Number(roundArg.slice(8)) : 1;
  if (
    !['regression', 'balanced'].includes(split) ||
    !Number.isInteger(selectedRound) ||
    selectedRound < 1 ||
    selectedRound > 3 ||
    (split !== 'balanced' && selectedRound !== 1)
  )
    throw new Error('INVALID_PHASE_OR_ROUND');
  if (!free) throw new Error('FREE_TIER_CONFIRMATION_REQUIRED');
  const root = resolve(__dirname, '../..'),
    dir = resolve(root, 'artifacts/m6-gemini');
  await mkdir(dir, { recursive: true });
  const lockPath = resolve(dir, 'evaluation.lock');
  const lock = await open(lockPath, 'wx', 0o600);
  let inFlight = false;
  try {
    const bundle = JSON.parse(await readFile(resolve(dir, `bundle-${version}.json`), 'utf8'));
    if (split === 'balanced') {
      const previousName =
        selectedRound === 1
          ? `regression-${version}-generation`
          : `balanced-${version}-round-${selectedRound - 1}-generation`;
      const previousText = await readFile(resolve(dir, `${previousName}.json`), 'utf8');
      const previous = JSON.parse(previousText);
      const gate = JSON.parse(await readFile(resolve(dir, `${previousName}-review.json`), 'utf8'));
      const expected = selectedRound === 1 ? 6 : 60;
      if (
        gate.report_hash !== sha256(previousText) ||
        gate.decision !== 'PASS_ZERO_CRITICAL_ERRORS_AND_COMPLETE' ||
        gate.prompt_version !== promptVersion ||
        previous.status !== 'complete_structural_run' ||
        previous.results.length !== expected ||
        !previous.results.every((r: any) => r.expected_outcome_met)
      )
        throw new Error('PREVIOUS_PHASE_SEMANTIC_REVIEW_REQUIRED');
    }
    const fixture = JSON.parse(
      await readFile(resolve(root, `tests/fixtures/m6/gemini-${version}-evaluation.json`), 'utf8'),
    );
    const collection = JSON.parse(
      await readFile(resolve(root, 'knowledge/policies/ticketflow-v1.json'), 'utf8'),
    );
    if (
      bundle.fixture_hash !== sha256(canonical(fixture)) ||
      bundle.collection_hash !== sha256(canonical(collection))
    )
      throw new Error('FROZEN_INPUT_CHANGED');
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('MISSING_KEY');
    const adapter = new GeminiPolicyGenerator(apiKey);
    const ledgerPath = resolve(dir, 'request-ledger.json');
    let ledger: {
      version: number;
      attempts: { at: string; case_id: string; prompt_phase: string }[];
    };
    try {
      ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
    } catch (e: any) {
      if (e.code !== 'ENOENT') throw e;
      ledger = { version: 1, attempts: [] };
    }
    if (ledger.version !== 1 || !Array.isArray(ledger.attempts)) throw new Error('INVALID_LEDGER');
    const resultsPath = resolve(
      dir,
      `${split}-${version}${split === 'balanced' ? `-round-${selectedRound}` : ''}-generation.json`,
    );
    let report: any;
    try {
      report = JSON.parse(await readFile(resultsPath, 'utf8'));
    } catch (e: any) {
      if (e.code !== 'ENOENT') throw e;
      report = {
        split,
        selected_round: selectedRound,
        model: GEMINI_MODEL,
        prompt_version: promptVersion,
        fixture_hash: bundle.fixture_hash,
        collection_hash: bundle.collection_hash,
        billing: 'User-attested Free Tier/no billing; not independently observable from API key',
        human_review: 'pending',
        results: [],
        status: 'in_progress',
      };
    }
    if (report.fixture_hash !== bundle.fixture_hash || report.prompt_version !== promptVersion)
      throw new Error('REPORT_CONFIGURATION_CHANGED');
    if (typeof report.status === 'string' && report.status.startsWith('stopped_'))
      throw new Error('PREVIOUS_FAILURE_REQUIRES_REVIEW_NO_AUTOMATIC_RESUME');
    if (reviewEach && report.results.length) {
      const previousText = await readFile(resultsPath, 'utf8');
      const gate = JSON.parse(
        await readFile(resultsPath.replace(/\.json$/, '-review.json'), 'utf8'),
      );
      if (
        gate.report_hash !== sha256(previousText) ||
        gate.decision !== 'PASS_ZERO_CRITICAL_ERRORS_AND_COMPLETE' ||
        gate.prompt_version !== promptVersion
      )
        throw new Error('PER_CASE_SEMANTIC_REVIEW_REQUIRED');
    }
    const persist = async () => {
      await writeFile(resultsPath + '.tmp', JSON.stringify(report, null, 2) + '\n', {
        mode: 0o600,
      });
      await rename(resultsPath + '.tmp', resultsPath);
    };
    const cases = bundle.cases.filter((c: any) => c.split === split);
    if (cases.length !== (split === 'regression' ? 6 : 60))
      throw new Error('FROZEN_CASE_COUNT_CHANGED');
    let stop = false;
    let awaitingReview = false;
    for (const c of cases) {
      if (report.results.some((r: any) => r.id === c.id && r.round === selectedRound)) continue;
      const reserve = async () => {
        const count = ledger.attempts.filter(
          (a) => a.at.slice(0, 10) === new Date().toISOString().slice(0, 10),
        ).length;
        if (
          ledger.attempts.length >= 500 ||
          count >= 100 ||
          ledger.attempts.filter((a) => a.prompt_phase.startsWith('v8-')).length >= 96
        )
          throw new Error('CALL_LIMIT');
        const last = ledger.attempts.at(-1);
        if (last) {
          const wait = 15_100 - (Date.now() - Date.parse(last.at));
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        }
        ledger.attempts.push({
          at: new Date().toISOString(),
          case_id: c.id,
          prompt_phase: `${version}-${split}-${selectedRound}`,
        });
        const temp = ledgerPath + '.tmp';
        await writeFile(temp, JSON.stringify(ledger, null, 2) + '\n', { mode: 0o600 });
        await rename(temp, ledgerPath);
        inFlight = true;
      };
      const generated = await adapter.generate(c.question, c.extract, reserve);
      inFlight = false;
      const outputIds = generated.output?.claims.flatMap((cl) => cl.citation_ids) ?? [];
      const gold = c.required_policy_ids as string[];
      const covered = gold.every((id) =>
        c.extract.citations.some(
          (cit: any) => cit.policy_id === id && outputIds.includes(cit.chunk_id),
        ),
      );
      const pipeline =
        generated.status === 'LOCAL_BOUNDARY'
          ? (generated.local_outcome ?? c.extract.outcome)
          : (generated.output?.outcome ?? 'UNAVAILABLE');
      report.results.push({
        ...c,
        round: selectedRound,
        generation: generated,
        pipeline_outcome: pipeline,
        required_source_coverage: gold.length ? covered : null,
        expected_outcome_met:
          c.expected_outcome === 'ANSWER'
            ? pipeline === 'ANSWER' && covered
            : pipeline === c.expected_outcome,
        semantic_correctness: 'UNREVIEWED',
      });
      if (generated.status === 'FAILED' || !report.results.at(-1).expected_outcome_met) {
        report.status =
          generated.status === 'FAILED'
            ? 'stopped_on_provider_failure'
            : 'stopped_on_acceptance_failure';
        report.stop_reason = generated.failure ?? 'EXPECTED_OUTCOME_OR_SOURCE_COVERAGE_FAILED';
        stop = true;
      }
      await persist();
      console.log(
        JSON.stringify({
          split,
          round: selectedRound,
          id: c.id,
          status: generated.status,
          outcome: pipeline,
          processed: report.results.length,
        }),
      );
      if (stop) break;
      if (reviewEach && generated.status === 'GENERATED') {
        awaitingReview = true;
        break;
      }
    }
    if (!stop)
      report.status =
        awaitingReview && report.results.length < cases.length
          ? 'awaiting_semantic_review'
          : 'complete_structural_run';
    report.reserved_generation_calls = ledger.attempts.length;
    report.completed_cases = report.results.length;
    report.expected_cases = cases.length;
    report.passing_structural_cases = report.results.filter(
      (r: any) => r.expected_outcome_met,
    ).length;
    await persist();
    console.log(
      JSON.stringify({
        split,
        status: report.status,
        processed: report.results.length,
        expected: report.expected_cases,
        calls: ledger.attempts.length,
        structural_passes: report.passing_structural_cases,
        human_review: 'pending',
      }),
    );
  } finally {
    await lock.close();
    // An uncertain in-flight attempt retains the lock for operator inspection.
    if (!inFlight) await unlink(lockPath);
  }
}
main().catch(() => {
  console.error(
    'GEMINI_EVALUATION_STOPPED; inspect sanitized local report/ledger. No retry or paid fallback.',
  );
  process.exitCode = 1;
});
