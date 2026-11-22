export const horizon = 7;
export const salesDays = 28;
export const origins = [14, 21] as const;
export const categories = ['CONCERT', 'MOVIE', 'STAND_UP'] as const;
export const datasetVersion = 'm8-synthetic-v1';
export const seed = 734901;
const msPerDay = 86_400_000;

export type Category = (typeof categories)[number];
export type Cohort = 'reference' | 'validation' | 'holdout' | 'stress';
export type EventHistory = {
  id: string;
  category: Category;
  cohort: Cohort;
  opens: number;
  closes: number;
  capacity: number;
  sold: number[];
};

export function dateForDay(day: number) {
  return new Date(day * msPerDay).toISOString().slice(0, 10);
}

const cohorts = [
  { name: 'reference', start: '2024-01-01', events: 84 },
  { name: 'validation', start: '2024-06-01', events: 36 },
  { name: 'holdout', start: '2024-09-01', events: 48 },
  { name: 'stress', start: '2024-12-01', events: 36 },
] as const;

export function generateEvents(): EventHistory[] {
  let state = seed;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const sampleCount = (rate: number) => {
    const limit = Math.exp(-rate);
    let samples = 0;
    let product = 1;
    do {
      product *= random();
      samples++;
    } while (product > limit);
    return samples - 1;
  };

  return cohorts.flatMap(({ name, start, events }) =>
    Array.from({ length: events }, (_, index) => {
      const categoryIndex = index % categories.length;
      const category = categories[categoryIndex];
      const opens = Date.parse(start) / msPerDay + index;
      const capacity = [110, 68, 46][categoryIndex] + Math.floor(random() * 110);
      const interest = index % 11 === 0 ? 0.06 : 0.45 + 2.65 * random();
      const launch = random() * 1.8;
      const closing = [2, 0.7, 1.3][categoryIndex] * (0.5 + random());
      const drop = index % 2 === 0;
      let remaining = capacity;
      const sold = Array.from({ length: salesDays }, (_, day) => {
        const weekday = (opens + day + 4) % 7;
        const weekend = weekday === 0 || weekday === 6 ? 1.26 : 1;
        const launchInterest = launch * (1 - Math.min(7, day) / 7);
        const closingInterest = closing * (Math.max(day - 16, 0) / 10) ** 2;
        const shock = name === 'stress' && day >= 14 ? (drop ? 0.22 : 2.9) : 1;
        const desired = sampleCount(
          ((capacity * interest) / salesDays) *
            (0.5 + launchInterest + closingInterest) *
            weekend *
            shock *
            (0.75 + 0.5 * random()),
        );
        const confirmed = Math.min(desired, remaining);
        remaining -= confirmed;
        return confirmed;
      });
      return {
        id: `${name}-${String(index + 1).padStart(3, '0')}`,
        category,
        cohort: name,
        opens,
        closes: opens + salesDays,
        capacity,
        sold,
      };
    }),
  );
}
