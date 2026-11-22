import { readFileSync } from 'node:fs';
import { evaluate, partition } from '../scripts/forecast/evaluation';
import { generateEvents, type EventHistory } from '../scripts/forecast/fixtures';
import { forecast, snapshot, type ReferenceWindow } from '../scripts/forecast/model';

const plan = { id: 'target', category: 'CONCERT', opens: 100, closes: 128, capacity: 100 } as const;
const observed = Array<number>(14).fill(1);

test('the cutoff excludes all future outcomes from recent sales and remaining capacity', () => {
  const before = observed.concat(Array<number>(14).fill(2));
  const after = observed.concat(Array<number>(14).fill(4));
  const a = snapshot(plan, before.slice(0, 14))!;
  const b = snapshot(plan, after.slice(0, 14))!;
  expect(a).toEqual(b);
  expect(a).toMatchObject({ cutoff: 114, earlier: 7, recent: 7, remaining: 86 });
  expect(forecast(a, [])).toEqual({ baseline: 7, candidate: 7, fallback: true });
});

test('forecast abstains for incomplete or invalid histories and horizons after close', () => {
  expect(snapshot(plan, Array<number>(13).fill(1))).toBeNull();
  expect(snapshot(plan, Array<number>(22).fill(1))).toBeNull();
  expect(snapshot(plan, Array<number>(14))).toBeNull();
  expect(snapshot(plan, observed.concat(-1))).toBeNull();
  expect(snapshot(plan, Array<number>(14).fill(10))).toBeNull();
  expect(snapshot(plan, Array<number>(21).fill(1))?.cutoff).toBe(121);
});

test('only completed different events in the same category and sales age can be analogues', () => {
  const view = snapshot(plan, observed)!;
  const complete = [10, 12, 14, 16, 18].map((outcome, index): ReferenceWindow => ({
    ...view,
    id: `reference-${index}`,
    availableFrom: view.cutoff,
    outcome,
  }));
  const eligibleButFurther = { ...complete[0], id: 'far', earlier: 30, outcome: 85 };
  const excluded = [
    { ...complete[0], id: 'future', outcome: 70, availableFrom: view.cutoff + 1 },
    { ...complete[0], id: 'wrong-age', age: 21, outcome: 70 },
    { ...complete[0], id: 'wrong-category', category: 'MOVIE' as const, outcome: 70 },
    { ...complete[0], id: view.id, outcome: 70 },
  ];
  expect(forecast(view, [...complete, eligibleButFurther, ...excluded])).toEqual({
    baseline: 7,
    candidate: 14,
    fallback: false,
  });
  expect(forecast(view, [...complete.slice(1), ...excluded]).fallback).toBe(true);

  const tight = snapshot({ ...plan, capacity: 18 }, observed)!;
  const highOutcomes = complete.map((match) => ({ ...match, outcome: 50 }));
  expect(forecast(tight, highOutcomes)).toEqual({ baseline: 4, candidate: 4, fallback: false });
  const soldOut = snapshot({ ...plan, capacity: 14 }, observed)!;
  expect(forecast(soldOut, [])).toEqual({ baseline: 0, candidate: 0, fallback: false });
});

test('the split rejects repeated events and overlap that exposes later sales', () => {
  const events = generateEvents();
  expect(partition(events).holdout).toHaveLength(48);
  expect(() => partition([...events, { ...events[0], cohort: 'holdout' }])).toThrow('unique');
  const overlapping = events.map((event): EventHistory =>
    event.id === 'holdout-001'
      ? { ...event, opens: events[0].opens, closes: events[0].closes }
      : event,
  );
  expect(() => partition(overlapping)).toThrow('chronological');
});

test('the frozen report and every scored window reproduce with the same capacity limits', () => {
  const { report, csv } = evaluate();
  expect(`${JSON.stringify(report, null, 2)}\n`).toBe(
    readFileSync('docs/testing/m8/forecast-v1.json', 'utf8'),
  );
  expect(csv).toBe(readFileSync('docs/testing/m8/predictions-v1.csv', 'utf8'));
  const [, ...rows] = csv.trimEnd().split('\n');
  expect(rows).toHaveLength(240);
  for (const row of rows) {
    const [remaining, actual, baseline, candidate] = row.split(',').slice(9, 13).map(Number);
    expect(Math.min(actual, baseline, candidate)).toBeGreaterThanOrEqual(0);
    expect(Math.max(actual, baseline, candidate)).toBeLessThanOrEqual(remaining);
  }
});
