import { type EventHistory, horizon } from './fixtures';

type EventPlan = Pick<EventHistory, 'id' | 'category' | 'opens' | 'closes' | 'capacity'>;
type SalesSnapshot = {
  id: string;
  category: EventPlan['category'];
  cutoff: number;
  age: number;
  capacity: number;
  earlier: number;
  recent: number;
  remaining: number;
};
export type ReferenceWindow = SalesSnapshot & { availableFrom: number; outcome: number };

export const neighborCount = 5;
export const sum = (counts: readonly number[]) => counts.reduce((total, count) => total + count, 0);

export function snapshot(plan: EventPlan, observed: readonly number[]): SalesSnapshot | null {
  const age = observed.length;
  const cutoff = plan.opens + age;
  const sold = sum(observed);
  if (
    age < horizon * 2 ||
    !Number.isSafeInteger(plan.opens) ||
    !Number.isSafeInteger(plan.closes) ||
    cutoff + horizon > plan.closes ||
    !Number.isSafeInteger(plan.capacity) ||
    plan.capacity <= 0 ||
    sold > plan.capacity ||
    Array.from(observed).some((count) => !Number.isSafeInteger(count) || count < 0)
  ) {
    return null;
  }
  return {
    id: plan.id,
    category: plan.category,
    age,
    cutoff,
    capacity: plan.capacity,
    earlier: sum(observed.slice(-2 * horizon, -horizon)),
    recent: sum(observed.slice(-horizon)),
    remaining: plan.capacity - sold,
  };
}

export function forecastWithInterval(target: SalesSnapshot, reference: readonly ReferenceWindow[]) {
  const baseline = Math.min(target.remaining, target.recent);
  if (target.remaining === 0)
    return {
      baseline,
      candidate: 0,
      intervalMin: 0,
      intervalMax: 0,
      fallback: false,
      analogues: 0,
    };

  const nearest = reference
    .filter(
      (match) =>
        match.id !== target.id &&
        match.category === target.category &&
        match.age === target.age &&
        match.availableFrom <= target.cutoff,
    )
    .map((match) => ({
      match,
      distance:
        (match.earlier / match.capacity - target.earlier / target.capacity) ** 2 +
        (match.recent / match.capacity - target.recent / target.capacity) ** 2,
    }))
    .sort((a, b) => a.distance - b.distance || a.match.id.localeCompare(b.match.id, 'en'))
    .slice(0, neighborCount);
  if (nearest.length < neighborCount)
    return {
      baseline,
      candidate: baseline,
      intervalMin: baseline,
      intervalMax: baseline,
      fallback: true,
      analogues: nearest.length,
    };
  const outcomeShares = nearest.map(({ match }) => match.outcome / match.capacity);
  outcomeShares.sort((a, b) => a - b);
  const median = outcomeShares[Math.floor(neighborCount / 2)];
  const candidate = Math.min(target.remaining, Math.round(median * target.capacity));
  const intervalMin = Math.min(target.remaining, Math.round(outcomeShares[0] * target.capacity));
  const intervalMax = Math.min(
    target.remaining,
    Math.round(outcomeShares[outcomeShares.length - 1] * target.capacity),
  );
  return {
    baseline,
    candidate,
    intervalMin,
    intervalMax,
    fallback: false,
    analogues: nearest.length,
  };
}

export function forecast(target: SalesSnapshot, reference: readonly ReferenceWindow[]) {
  const { baseline, candidate, fallback } = forecastWithInterval(target, reference);
  return { baseline, candidate, fallback };
}
