'use client';

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active hold',
  CHECKOUT_PENDING: 'Checkout in progress',
  CONFIRMED: 'Confirmed',
  PENDING: 'Pending',
  EXPIRED: 'Expired',
  FAILED: 'Failed',
  COMPLETED: 'Completed',
  RELEASED: 'Released',
  SUCCEEDED: 'Succeeded',
  NOT_REQUIRED: 'Not required',
  INITIATED: 'In progress',
};

export function statusLabel(value: string | null | undefined): string {
  if (!value) return 'Not required';
  const key = value.toUpperCase();
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  return value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

const LEGACY_TIER_MAP: Record<string, string> = {
  '#8054bd': '#9e2a20',
  '#347dba': '#1e4b6b',
  '#26867b': '#1b5a47',
};

export function tierColor(hex: string | null | undefined, label?: string): string {
  const normalized = (hex || '').trim().toLowerCase();
  if (LEGACY_TIER_MAP[normalized]) return LEGACY_TIER_MAP[normalized];
  if (normalized) return normalized;
  const key = (label || '').toLowerCase();
  if (key.includes('vip')) return '#9e2a20';
  if (key.includes('stand')) return '#1b5a47';
  return '#1e4b6b';
}

const iconProps = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

export function IconClose() {
  return (
    <svg {...iconProps}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function IconChevronLeft() {
  return (
    <svg {...iconProps}>
      <path d="M10 3.5L5.5 8 10 12.5" />
    </svg>
  );
}

export function IconChevronRight() {
  return (
    <svg {...iconProps}>
      <path d="M6 3.5L10.5 8 6 12.5" />
    </svg>
  );
}

export function IconExternal() {
  return (
    <svg {...iconProps} width={14} height={14}>
      <path d="M6 3.5H3.5v9h9V10M9.5 3.5h3v3M12.5 3.5L7 9" />
    </svg>
  );
}

export function IconCheck() {
  return (
    <svg {...iconProps} width={22} height={22} strokeWidth={2}>
      <path d="M3.2 8.4l3.1 3.1 6.5-6.8" />
    </svg>
  );
}

export function IconClock() {
  return (
    <svg {...iconProps} width={22} height={22}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3.2l2.2 1.3" />
    </svg>
  );
}

export function IconMinus() {
  return (
    <svg {...iconProps} width={22} height={22}>
      <path d="M3.5 8h9" />
    </svg>
  );
}

export function IconPlus() {
  return (
    <svg {...iconProps} width={15} height={15}>
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </svg>
  );
}

export function IconMenu() {
  return (
    <svg {...iconProps} width={18} height={18}>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    </svg>
  );
}
