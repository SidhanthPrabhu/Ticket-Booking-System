import { createHash } from 'node:crypto';
import {
  categories,
  datasetVersion,
  dateForDay,
  generateEvents,
  horizon,
  origins,
  salesDays,
  seed,
  type Cohort,
  type EventHistory,
} from './fixtures';
import { forecast, neighborCount, snapshot, sum, type ReferenceWindow } from './model';

const cohorts = ['reference', 'validation', 'holdout', 'stress'] as const;
const evaluationCohorts = ['validation', 'holdout', 'stress'] as const;
type Method = 'baseline' | 'candidate';

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex');

export function partition(events: readonly EventHistory[]) {
  if (new Set(events.map((event) => event.id)).size !== events.length) {
    throw new Error('Event IDs must be unique across all cohorts.');
  }
  for (const { opens, closes, sold, capacity } of events) {
    if (
      !Number.isSafeInteger(opens) ||
      !Number.isSafeInteger(capacity) ||
      capacity <= 0 ||
      closes !== opens + salesDays ||
      sold.length !== salesDays ||
      Array.from(sold).some((tickets) => !Number.isSafeInteger(tickets) || tickets < 0) ||
      sum(sold) > capacity
    ) {
      throw new Error('Expected a complete sales calendar with valid capacity and daily counts.');
    }
  }
  const groups = Object.fromEntries(
    cohorts.map((cohort) => [cohort, events.filter((event) => event.cohort === cohort)]),
  ) as Record<Cohort, EventHistory[]>;
  let latestClose = -Infinity;
  for (const cohort of cohorts) {
    const group = groups[cohort];
    if (!group.length || group.some((event) => event.opens < latestClose)) {
      throw new Error('Cohorts must be nonempty and chronological, with disjoint sales periods.');
    }
    latestClose = Math.max(...group.map((event) => event.closes));
  }
  return groups;
}

function cutoff(event: EventHistory, age: number) {
  const view = snapshot(event, event.sold.slice(0, age));
  if (!view) throw new Error(`Invalid forecast snapshot for ${event.id} at age ${age}.`);
  return view;
}

function target(event: EventHistory, age: number) {
  return sum(event.sold.slice(age, age + horizon));
}

function predict(events: readonly EventHistory[], reference: readonly ReferenceWindow[]) {
  return events.flatMap((event) =>
    origins.map((age) => {
      const view = cutoff(event, age);
      const prediction = forecast(view, reference);
      return {
        cohort: event.cohort,
        id: event.id,
        category: event.category,
        cutoffUtc: dateForDay(view.cutoff),
        endUtcExclusive: dateForDay(view.cutoff + horizon),
        age,
        capacity: view.capacity,
        previousWeek: view.earlier,
        recentWeek: view.recent,
        remaining: view.remaining,
        actual: target(event, age),
        ...prediction,
      };
    }),
  );
}

type Prediction = ReturnType<typeof predict>[number];

function metrics(rows: Prediction[], method: Method) {
  const errors = rows.map((row) => row[method] - row.actual);
  const round = (value: number) => Number(value.toFixed(3));
  return {
    mae: round(sum(errors.map(Math.abs)) / rows.length),
    rmse: round(Math.sqrt(sum(errors.map((value) => value ** 2)) / rows.length)),
    bias: round(sum(errors) / rows.length),
  };
}

function compare(rows: Prediction[]) {
  return {
    windows: rows.length,
    baseline: metrics(rows, 'baseline'),
    candidate: metrics(rows, 'candidate'),
  };
}

function summarize(rows: Prediction[]) {
  const example = rows.find((row) => row.recentWeek >= 10 && row.remaining >= 10) ?? rows[0];
  return {
    ...compare(rows),
    fallbacks: rows.filter((row) => row.fallback).length,
    zeroSales: rows.filter((row) => row.actual === 0).length,
    soldOutAtCutoff: rows.filter((row) => row.remaining === 0).length,
    soldOutDuringHorizon: rows.filter((row) => row.remaining > 0 && row.actual === row.remaining)
      .length,
    byCategory: categories.map((category) => ({
      category,
      ...compare(rows.filter((row) => row.category === category)),
    })),
    byAge: origins.map((age) => ({ age, ...compare(rows.filter((row) => row.age === age)) })),
    example,
  };
}

export function evaluate() {
  const events = generateEvents();
  const groups = partition(events);
  const reference = groups.reference.flatMap((event) =>
    origins.map((age) => ({
      ...cutoff(event, age),
      availableFrom: event.closes,
      outcome: target(event, age),
    })),
  );
  const validation = predict(groups.validation, reference);
  const totalError = (method: Method) =>
    sum(validation.map((row) => Math.abs(row[method] - row.actual)));
  const selectedMethod =
    totalError('candidate') < totalError('baseline') ? 'candidate' : 'baseline';
  const predictions = {
    validation,
    holdout: predict(groups.holdout, reference),
    stress: predict(groups.stress, reference),
  };
  const csv = [
    'cohort,event_id,category,cutoff_utc,end_utc_exclusive,age_days,capacity,previous_week,recent_week,remaining,actual,baseline,candidate,candidate_fallback',
    ...evaluationCohorts.flatMap((cohort) =>
      predictions[cohort].map((row) => Object.values(row).join(',')),
    ),
    '',
  ].join('\n');

  const report = {
    version: 'forecast-v1',
    dataset: {
      version: datasetVersion,
      seed,
      sha256: sha256(JSON.stringify(events)),
      events: events.length,
      dailyCounts: events.length * salesDays,
      salesDays,
      cohorts: cohorts.map((cohort) => {
        const group = groups[cohort];
        return {
          cohort,
          events: group.length,
          firstOpenUtc: dateForDay(Math.min(...group.map((event) => event.opens))),
          lastCloseUtc: dateForDay(Math.max(...group.map((event) => event.closes))),
        };
      }),
    },
    horizonDays: horizon,
    origins,
    neighborCount,
    selectedMethod,
    predictionsSha256: sha256(csv),
    validation: summarize(validation),
    holdout: summarize(predictions.holdout),
    stress: summarize(predictions.stress),
  };
  return { report, csv };
}
