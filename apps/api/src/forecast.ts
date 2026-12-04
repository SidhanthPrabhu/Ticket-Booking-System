import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { fail } from './db';
import { parse } from './identity';
import { generateEvents, horizon, origins } from '../../../scripts/forecast/fixtures';
import { partition } from '../../../scripts/forecast/evaluation';
import {
  forecastWithInterval,
  snapshot,
  sum,
  type ReferenceWindow,
} from '../../../scripts/forecast/model';

const simulateInput = z
  .object({
    category: z.enum(['CONCERT', 'MOVIE', 'STAND_UP']),
    age: z.union([z.literal(14), z.literal(21)]),
    capacity: z.number().int().min(10).max(100_000),
    earlier: z.number().int().min(0).max(100_000),
    recent: z.number().int().min(0).max(100_000),
    sold_total: z.number().int().min(0).max(100_000).optional(),
  })
  .strict();

function resolveReportPath() {
  const candidates = [
    resolve(process.cwd(), 'docs/testing/m8/forecast-v1.json'),
    resolve(process.cwd(), '../../docs/testing/m8/forecast-v1.json'),
    resolve(__dirname, '../../../docs/testing/m8/forecast-v1.json'),
    resolve(__dirname, '../../../../../docs/testing/m8/forecast-v1.json'),
    resolve(__dirname, '../../../../../../docs/testing/m8/forecast-v1.json'),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('FORECAST_ARTIFACT_MISSING');
  return found;
}

@Injectable()
export class ForecastService {
  private readonly reference: ReferenceWindow[];
  private readonly cachedReport: Record<string, unknown>;

  constructor() {
    const events = generateEvents();
    const groups = partition(events);
    this.reference = groups.reference.flatMap((event) =>
      origins.map((age) => {
        const view = snapshot(event, event.sold.slice(0, age))!;
        return {
          ...view,
          availableFrom: event.closes,
          outcome: sum(event.sold.slice(age, age + horizon)),
        };
      }),
    );

    const raw = JSON.parse(readFileSync(resolveReportPath(), 'utf8'));
    const enrichCohort = (cohort: any) => {
      const ex = cohort.example;
      const syntheticTarget = {
        id: 'example-preview',
        category: ex.category,
        age: ex.age,
        cutoff: Number.MAX_SAFE_INTEGER,
        capacity: ex.capacity,
        earlier: ex.previousWeek,
        recent: ex.recentWeek,
        remaining: ex.remaining,
      };
      const interval = forecastWithInterval(syntheticTarget, this.reference);
      return {
        ...cohort,
        example: {
          ...ex,
          intervalMin: interval.intervalMin,
          intervalMax: interval.intervalMax,
          analogues: interval.analogues,
        },
      };
    };

    this.cachedReport = {
      ...raw,
      validation: enrichCohort(raw.validation),
      holdout: enrichCohort(raw.holdout),
      stress: enrichCohort(raw.stress),
    };
  }

  report() {
    return this.cachedReport;
  }

  simulate(body: unknown) {
    const input = parse(simulateInput, body);
    const sold = input.sold_total ?? input.earlier + input.recent;
    if (sold < input.earlier + input.recent || sold > input.capacity)
      fail(
        422,
        'INVALID_REQUEST',
        'Total sold tickets must be between (previous week + recent week) and capacity.',
      );
    const remaining = input.capacity - sold;
    const result = forecastWithInterval(
      {
        id: 'what-if-simulation',
        category: input.category,
        age: input.age,
        cutoff: Number.MAX_SAFE_INTEGER,
        capacity: input.capacity,
        earlier: input.earlier,
        recent: input.recent,
        remaining,
      },
      this.reference,
    );
    return {
      category: input.category,
      age: input.age,
      capacity: input.capacity,
      earlier: input.earlier,
      recent: input.recent,
      sold_total: sold,
      remaining,
      baseline: result.baseline,
      candidate: result.candidate,
      interval_min: result.intervalMin,
      interval_max: result.intervalMax,
      analogues: result.analogues,
      fallback: result.fallback,
      synthetic_only: true,
    };
  }
}
