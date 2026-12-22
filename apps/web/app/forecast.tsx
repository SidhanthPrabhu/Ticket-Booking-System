'use client';

import { useEffect, useState } from 'react';
import { categoryLabels } from '../../../packages/contracts/src';
import staticReport from '../../../docs/testing/m8/forecast-v1.json';
import { api } from './api';

type CohortKey = 'holdout' | 'stress' | 'validation';
type ScoreSet = { mae: number; rmse: number; bias: number };
type CohortReport = (typeof staticReport)['holdout'] & {
  example: (typeof staticReport)['holdout']['example'] & {
    intervalMin?: number;
    intervalMax?: number;
    analogues?: number;
  };
};
type ForecastReport = Omit<typeof staticReport, CohortKey> & Record<CohortKey, CohortReport>;

type SimulationResult = {
  category: keyof typeof categoryLabels;
  age: 14 | 21;
  capacity: number;
  earlier: number;
  recent: number;
  sold_total: number;
  remaining: number;
  baseline: number;
  candidate: number;
  interval_min: number;
  interval_max: number;
  analogues: number;
  fallback: boolean;
};

const cohorts: Record<CohortKey, string> = {
  holdout: 'Held-out events',
  stress: 'Sales shift stress test',
  validation: 'Validation events',
};
const methods = { baseline: 'Trailing-week baseline', candidate: 'Nearest historical events' };
const scores = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });

function MaeChart({
  rows,
}: {
  rows: { label: string; baseline: ScoreSet; candidate: ScoreSet }[];
}) {
  const maxVal = Math.max(1, ...rows.flatMap((row) => [row.baseline.mae, row.candidate.mae]));
  const rowHeight = 46;
  const width = 440;
  const labelWidth = 152;
  const barMax = width - labelWidth - 54;
  const height = rows.length * rowHeight + 24;
  return (
    <figure className="forecast-chart">
      <figcaption className="small muted">
        Mean absolute error in tickets (lower is better) — dark: trailing-week baseline, vermilion:
        5-NN historical analogues
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Bar chart comparing baseline and nearest historical events MAE"
      >
        {rows.map((row, index) => {
          const y = index * rowHeight + 8;
          const bWidth = Math.max(3, (row.baseline.mae / maxVal) * barMax);
          const cWidth = Math.max(3, (row.candidate.mae / maxVal) * barMax);
          return (
            <g key={row.label} transform={`translate(0, ${y})`}>
              <text x="0" y="15" fontSize="12" fill="var(--ink)">
                {row.label}
              </text>
              <rect x={labelWidth} y="2" width={bWidth} height="13" rx="2" fill="var(--dark)" />
              <text x={labelWidth + bWidth + 6} y="13" fontSize="11.5" fill="var(--ink)">
                {scores.format(row.baseline.mae)}
              </text>
              <rect x={labelWidth} y="18" width={cWidth} height="13" rx="2" fill="var(--accent)" />
              <text x={labelWidth + cWidth + 6} y="29" fontSize="11.5" fill="var(--ink)">
                {scores.format(row.candidate.mae)}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export default function Forecast() {
  const [report, setReport] = useState<ForecastReport>(staticReport);
  const [cohort, setCohort] = useState<CohortKey>('holdout');
  const [simCategory, setSimCategory] = useState<keyof typeof categoryLabels>('CONCERT');
  const [simAge, setSimAge] = useState<14 | 21>(21);
  const [simCapacity, setSimCapacity] = useState(240);
  const [simEarlier, setSimEarlier] = useState(32);
  const [simRecent, setSimRecent] = useState(24);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [simError, setSimError] = useState('');
  const [simBusy, setSimBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void api<ForecastReport>('/admin/forecasts')
      .then((live) => {
        if (active) setReport(live);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const result = report[cohort];
  const { example } = result;
  const selected = report.selectedMethod as keyof typeof methods;
  const groupRows = [
    ...result.byCategory.map((row) => ({
      ...row,
      label: categoryLabels[row.category as keyof typeof categoryLabels],
    })),
    ...result.byAge.map((row) => ({ ...row, label: `After ${row.age} days on sale` })),
  ];

  async function runSimulation() {
    setSimBusy(true);
    setSimError('');
    try {
      const output = await api<SimulationResult>('/admin/forecasts/simulate', {
        method: 'POST',
        body: JSON.stringify({
          category: simCategory,
          age: simAge,
          capacity: simCapacity,
          earlier: simEarlier,
          recent: simRecent,
        }),
      });
      setSimResult(output);
    } catch (e) {
      setSimError(e instanceof Error ? e.message : 'Simulation failed.');
    } finally {
      setSimBusy(false);
    }
  }

  return (
    <section className="panel forecast-panel" aria-labelledby="forecast-title">
      <h2 id="forecast-title">Seven-day ticket sales forecast</h2>
      <p className="muted">
        Estimate confirmed ticket sales within remaining venue capacity over the next seven UTC
        days. All sales shown here are fictional.
      </p>
      <div className="forecast-simulator-box">
        <h3>What-if demand simulator</h3>
        <p className="small muted">
          Compare the 5-nearest-neighbor historical analogue forecast (with uncertainty range)
          against a trailing-week baseline across 84 synthetic reference shows.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSimulation();
          }}
        >
          <div className="form-row">
            <label>
              Event category
              <select
                value={simCategory}
                onChange={(e) => setSimCategory(e.target.value as keyof typeof categoryLabels)}
              >
                {Object.entries(categoryLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Days on sale
              <select value={simAge} onChange={(e) => setSimAge(Number(e.target.value) as 14 | 21)}>
                <option value={14}>14 days</option>
                <option value={21}>21 days</option>
              </select>
            </label>
            <label>
              Capacity
              <input
                type="number"
                min={10}
                max={100000}
                value={simCapacity}
                onChange={(e) => setSimCapacity(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="form-row">
            <label>
              Previous 7-day sales
              <input
                type="number"
                min={0}
                max={simCapacity}
                value={simEarlier}
                onChange={(e) => setSimEarlier(Number(e.target.value))}
              />
            </label>
            <label>
              Recent 7-day sales
              <input
                type="number"
                min={0}
                max={simCapacity}
                value={simRecent}
                onChange={(e) => setSimRecent(Number(e.target.value))}
              />
            </label>
          </div>
          <div>
            <button type="submit" className="primary" disabled={simBusy}>
              {simBusy ? 'Computing…' : 'Run 7-day forecast'}
            </button>
          </div>
        </form>
        {simError && (
          <p role="alert" className="alert">
            {simError}
          </p>
        )}
        {simResult && (
          <dl className="status-grid">
            <div>
              <dt>Trailing-week baseline</dt>
              <dd>{simResult.baseline} tickets</dd>
            </div>
            <div>
              <dt>5-NN median forecast</dt>
              <dd>{simResult.candidate} tickets</dd>
            </div>
            <div>
              <dt>5-NN analogue range</dt>
              <dd>
                {simResult.interval_min}–{simResult.interval_max} tickets ({simResult.analogues}{' '}
                analogues)
              </dd>
            </div>
            <div>
              <dt>Remaining capacity</dt>
              <dd>{simResult.remaining} tickets</dd>
            </div>
          </dl>
        )}
      </div>

      <h3>Model accuracy &amp; cohort evaluation</h3>
      <div className="form-row">
        <label htmlFor="forecast-cohort">
          Evaluation cohort
          <select
            id="forecast-cohort"
            value={cohort}
            onChange={(event) => setCohort(event.target.value as CohortKey)}
          >
            {Object.entries(cohorts).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p role="status" className="small muted">
        {result.windows} forecasts. Validation selected {methods[selected].toLowerCase()}.
      </p>
      <table className="forecast-table">
        <caption>Forecast errors in tickets</caption>
        <thead>
          <tr>
            <th scope="col">Method</th>
            <th scope="col">
              <abbr title="Mean absolute error">MAE</abbr>
            </th>
            <th scope="col">
              <abbr title="Root mean squared error">RMSE</abbr>
            </th>
            <th scope="col">Bias</th>
          </tr>
        </thead>
        <tbody>
          {(['baseline', 'candidate'] as const).map((method) => (
            <tr key={method}>
              <th scope="row">{methods[method]}</th>
              <td>{scores.format(result[method].mae)}</td>
              <td>{scores.format(result[method].rmse)}</td>
              <td>{scores.format(result[method].bias)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        Lower MAE and RMSE are better. Positive bias means the forecast overshot actual sales.
      </p>
      <MaeChart rows={groupRows} />
      <details>
        <summary>Mean absolute error by event type and sales age</summary>
        <table className="forecast-table">
          <caption>Mean absolute error in tickets</caption>
          <thead>
            <tr>
              <th scope="col">Forecast group</th>
              <th scope="col">Baseline</th>
              <th scope="col">Historical events</th>
            </tr>
          </thead>
          <tbody>
            {groupRows.map(({ label, baseline, candidate }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{scores.format(baseline.mae)}</td>
                <td>{scores.format(candidate.mae)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <h3>Example forecast</h3>
      <p className="small muted">
        {categoryLabels[example.category as keyof typeof categoryLabels]} · {example.cutoffUtc} to{' '}
        {example.endUtcExclusive} (UTC, end excluded) · {example.remaining} tickets left at cutoff
      </p>
      <dl className="status-grid">
        <div>
          <dt>Trailing-week baseline</dt>
          <dd>{example.baseline} tickets</dd>
        </div>
        <div>
          <dt>Nearest historical events</dt>
          <dd>
            {example.candidate} tickets
            {example.intervalMin !== undefined && example.intervalMax !== undefined
              ? ` (5-NN range ${example.intervalMin}–${example.intervalMax})`
              : ''}
          </dd>
        </div>
        <div>
          <dt>Observed sales</dt>
          <dd>{example.actual} tickets</dd>
        </div>
      </dl>
    </section>
  );
}
