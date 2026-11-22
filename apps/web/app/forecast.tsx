'use client';

import { useState } from 'react';
import { categoryLabels } from '../../../packages/contracts/src';
import report from '../../../docs/testing/m8/forecast-v1.json';

const cohorts = {
  holdout: 'Held-out events',
  stress: 'Sales shift stress test',
  validation: 'Validation events',
} as const;
const methods = { baseline: 'Trailing-week baseline', candidate: 'Nearest historical events' };
const scores = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });

export default function Forecast() {
  const [cohort, setCohort] = useState<keyof typeof cohorts>('holdout');
  const result = report[cohort];
  const { example } = result;
  const selected = report.selectedMethod as keyof typeof methods;

  return (
    <section className="forecast-panel" aria-labelledby="forecast-title">
      <h2 id="forecast-title">Seven-day ticket sales forecast</h2>
      <p>
        This experiment estimates confirmed ticket sales within capacity for the next seven UTC
        days. All sales shown here are fictional.
      </p>
      <div className="form-row">
        <label htmlFor="forecast-cohort">
          Evaluation cohort
          <select
            id="forecast-cohort"
            value={cohort}
            onChange={(event) => setCohort(event.target.value as keyof typeof cohorts)}
          >
            {Object.entries(cohorts).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p role="status">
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
      <p>Lower MAE and RMSE are better. Positive bias means the forecast overshot sales.</p>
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
            {[
              ...result.byCategory.map((row) => ({
                ...row,
                label: categoryLabels[row.category as keyof typeof categoryLabels],
              })),
              ...result.byAge.map((row) => ({ ...row, label: `After ${row.age} days on sale` })),
            ].map(({ label, baseline, candidate }) => (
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
      <p>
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
          <dd>{example.candidate} tickets</dd>
        </div>
        <div>
          <dt>Observed sales</dt>
          <dd>{example.actual} tickets</dd>
        </div>
      </dl>
    </section>
  );
}
