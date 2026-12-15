# M8 seven-day ticket-sales forecasting evidence

2026-11-22 · `forecast-v1` · fictional aggregate data. The [experiment plan](../m8-forecasting-plan.md) defines the target, methods and completion criteria. The [versioned JSON](m8/forecast-v1.json) records the seed, hashes, chronological cohorts, forecast counts, and all subgroup results. The [CSV](m8/predictions-v1.csv) retains both predictions and the observed outcome for every evaluated cutoff.

## Data and cutoff

The seeded generator produces 204 fictional events with 5,712 daily sales counts, 28 per event. These are performance-level aggregates across three categories. Generated counts reflect different levels of interest, launch and closing effects, weekdays, random variation and a capacity cap. The stress cohort introduces a sustained increase or decrease in interest starting on day 14. Example rows are chosen by pre-cutoff sales and stock alone.

| Cohort | Events | Role | Forecast windows scored |
| --- | ---: | --- | ---: |
| Reference | 84 | Historical analogues | 0 |
| Validation | 36 | Select the lower-MAE method | 72 |
| Holdout | 48 | Evaluate transfer to later unseen events | 96 |
| Stress | 36 | Evaluate changed sales conditions | 72 |

Each cohort opens after the preceding cohort closes. Event IDs are distinct across cohorts. Two cutoffs per event forecast days 14–20 and 21–27 after sales open, with days indexed from zero. The snapshot receives only the calendar and sales through the preceding UTC day. The outcome is computed after prediction. A reference must share the category and sales-window age and must have closed by the prediction cutoff. The evaluator chooses the method from validation and uses the same references and methods for holdout and stress. The two forecasts for each event share history, so window count exceeds the number of independent events.

## Results

Errors are in tickets. Bias is predicted minus observed, so a negative value denotes underprediction. MAE remains defined for zero-sales windows. Lower MAE is the validation selection rule.

| Cohort | Baseline MAE | Candidate MAE | Baseline RMSE | Candidate RMSE | Baseline bias | Candidate bias |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Validation | 5.014 | **3.681** | 11.898 | 6.765 | −4.097 | −0.625 |
| Holdout | 3.854 | **3.021** | 9.425 | 5.204 | −3.021 | −0.313 |
| Stress | **9.361** | 11.347 | 17.264 | 19.150 | −4.000 | −2.569 |

The nearest-neighbor candidate was selected on validation. Its MAE was 21.6% lower on the held-out fictional cohort and 21.2% higher on the stress cohort. The holdout baseline also had lower MAE for movies (2.563 versus 2.938) and day-14 forecasts (1.792 versus 2.813). The candidate's largest improvement by origin was on day 21 (3.229 versus 5.917). No evaluated window needed the too-few-analogues fallback. The unit tests exercise that branch separately.

Thirty-three of 96 holdout windows started sold out and both methods returned zero. Among the other 63, baseline/candidate MAE was 5.873/4.603. On the 57 stress windows with stock at the cutoff, it was 11.825/14.333. Independent recalculation from the retained CSV matched the aggregate MAE, RMSE and bias to the recorded precision. The first cross-language check encountered a rounding tie on the candidate's holdout bias (−0.3125). Comparing within half a unit of the last reported decimal confirmed the results.

## Organizer view and limits

Sign in as an admin and open **Manage events → Forecasts**. The panel compares synthetic cohorts, shows error by event type and sales age, and displays one example with observed sales. It reads the versioned artifact. The hypothetical use is a planner comparing forecast methods before adopting a live feed.

The target is capacity-censored confirmed sales. Unmet demand, temporary holds, payments, campaign events and cross-event substitution are outside the generator. The benchmark supplies no empirical claim about live sales or pricing. A live rollout needs approved aggregate confirmation counts and point-in-time sales schedules, stock context, and a new event-disjoint temporal evaluation. Reassess the moving baseline under changed conditions before any operational use. No uncertainty intervals are estimated here.

## Verification

- Node 24.22.3 reproduced both evidence artifacts byte-for-byte. Five focused Jest cases checked input constraints, future-sales exclusion, reference eligibility, fallback, capacity, split integrity and evidence reproduction.
- The production image, API/web/evaluator typechecks and formatting check passed. The clean install reported 20 moderate audit findings in the project's existing dependency set.
- All 199 Jest tests passed across 10 suites in 580.254 seconds against disposable PostgreSQL. Closing reconciliation returned zero inventory or booking-history violations.
- All 15 packaged Chromium flows passed in 1.2 minutes. The two M8 flows covered an admin switching cohorts at a 390-pixel viewport, the read-only request path, and the buyer navigation boundary. The remaining flows covered booking and policy help. Closing inventory and booking-history reconciliation returned zero violations.

## Reproduce

After installing repository dependencies, check the retained artifacts or write a fresh copy into a new ignored directory. The evaluator runs locally without a database.

```bash
npm run forecast:evaluate -- --check
npm run forecast:evaluate -- --output artifacts/m8-reproduction
npm test -- --runTestsByPath tests/forecast.test.ts
```

Use the existing browser Compose overlays and add the M8 image overlay for packaged verification.

```bash
docker build -t ticketflow:m8-forecast .
m8_browser=(docker compose -p ticketflow-m8-browser -f infra/compose/compose.e2e.yaml -f compose.m6-browser.yaml -f compose.m8-browser.yaml)
"${m8_browser[@]}" up -d --no-build --wait db migrate seed policies api worker web
"${m8_browser[@]}" run --rm --no-deps browser npm run test:browser -- tests/browser/forecast.spec.ts tests/browser/booking.spec.ts tests/browser/policy.spec.ts --output /tmp/ticketflow-m8-browser
"${m8_browser[@]}" exec -T api npm run db:reconcile
"${m8_browser[@]}" down
```
