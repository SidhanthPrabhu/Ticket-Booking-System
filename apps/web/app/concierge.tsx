'use client';
import { useEffect, useRef, useState } from 'react';
import {
  categoryLabels,
  MAX_TOTAL_MINOR,
  type ConciergeFilters,
  type ConciergeInput,
  type ConciergeResult,
  type TicketOption,
} from '../../../packages/contracts/src';
import { api, paise, rupees, showTime } from './api';
import Dialog from './dialog';
import { plural } from './ui';

function Terms({ option }: { option: TicketOption }) {
  return (
    <>
      <p>
        {showTime(option.starts_at, option.timezone)} · {option.venue}, {option.city}
      </p>
      <p>
        {option.tier} · {option.section} · {plural(option.request.selection.quantity, 'ticket')}
      </p>
      {option.seats.length > 0 && (
        <p>
          {option.seats.map((seat) => `Row ${seat.row_label}, seat ${seat.seat_label}`).join(' · ')}
        </p>
      )}
      <p>
        <strong>{rupees(option.total_minor)} total</strong> · No added fees
      </p>
    </>
  );
}

export default function ConciergePanel({
  busy,
  onReserve,
  onOpenEvent,
}: {
  busy: boolean;
  onReserve: (
    proposal: string,
    option: TicketOption,
    returnFocus: HTMLButtonElement | null,
  ) => void;
  onOpenEvent?: (eventId: string, performanceId: string) => void;
}) {
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [result, setResult] = useState<ConciergeResult | null>(null);
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<TicketOption | null>(null);
  const [filters, setFilters] = useState<ConciergeFilters | null>(null);
  const [filtersFailed, setFiltersFailed] = useState(false);
  const [city, setCity] = useState('');
  const [eventTitle, setEventTitle] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api<ConciergeFilters>('/concierge/filters', { signal: controller.signal })
      .then(setFilters)
      .catch(() => {
        if (!controller.signal.aborted) setFiltersFailed(true);
      });
    return () => controller.abort();
  }, []);

  const events = filters?.events ?? [];
  const cities = new Map<string, string>();
  for (const event of events) {
    for (const name of event.cities) cities.set(name.toLowerCase(), name);
  }
  const matchesCity = (event: ConciergeFilters['events'][number], cityKey: string) =>
    !cityKey || event.cities.some((name) => name.toLowerCase() === cityKey);
  const cityEvents = events.filter((event) => matchesCity(event, city));

  async function search(form: HTMLFormElement) {
    const values = new FormData(form);
    const field = (name: string) => String(values.get(name) ?? '').trim() || undefined;
    setSearching(true);
    setError('');
    setResult(null);
    try {
      const input: ConciergeInput = {
        event_title: eventTitle || undefined,
        city: cities.get(city),
        date: field('date'),
        category: field('category') as ConciergeInput['category'],
        quantity: Number(field('quantity')),
        seating: field('seating') as ConciergeInput['seating'],
        max_total_minor:
          field('budget') === undefined ? undefined : paise(field('budget')!, MAX_TOTAL_MINOR),
      };
      setResult(
        await api<ConciergeResult>('/concierge/options', {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ticket search is temporarily unavailable.');
    } finally {
      setSearching(false);
    }
  }

  function resetFilters() {
    setCity('');
    setEventTitle('');
    setResult(null);
    setError('');
    formRef.current?.reset();
  }

  return (
    <section className="panel concierge-panel" aria-labelledby="concierge-title">
      <h1 id="concierge-title">Find tickets</h1>
      <p className="muted">
        Search live inventory by city, ticket count, seating type, and total INR budget.
      </p>
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          void search(e.currentTarget);
        }}
      >
        <div className="form-row">
          <label>
            City
            <select
              disabled={!filters || searching}
              value={city}
              onChange={(e) => {
                const nextCity = e.target.value;
                setCity(nextCity);
                if (
                  !events.some(
                    (event) => event.title === eventTitle && matchesCity(event, nextCity),
                  )
                )
                  setEventTitle('');
                setResult(null);
                setError('');
              }}
            >
              <option value="">Any city</option>
              {[...cities]
                .sort(([, a], [, b]) => a.localeCompare(b))
                .map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Category
            <select name="category">
              <option value="">Any category</option>
              {Object.entries(categoryLabels).map(([key, value]) => (
                <option key={key} value={key}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tickets
            <select name="quantity">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <details className="concierge-advanced" open>
          <summary>Refine by show, date, seating, or budget</summary>
          <div className="form-row">
            <label>
              Event title
              <select
                disabled={!filters || searching}
                value={eventTitle}
                onChange={(e) => {
                  setEventTitle(e.target.value);
                  setResult(null);
                  setError('');
                }}
              >
                <option value="">Any event</option>
                {cityEvents.map(({ title }) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Date at the venue
              <input name="date" type="date" />
            </label>
            <label>
              Seating
              <select name="seating">
                <option value="ANY">Any seating</option>
                <option value="STANDING">Standing</option>
                <option value="SEATED">Numbered seats</option>
                <option value="CONSECUTIVE">Consecutive numbers in one row</option>
              </select>
            </label>
            <label>
              Total budget (₹)
              <input name="budget" inputMode="decimal" maxLength={12} placeholder="e.g. 2000" />
            </label>
          </div>
        </details>
        {!filters && (
          <p className="small muted" aria-live="polite">
            {filtersFailed
              ? 'City and event filters are unavailable. You can still search across all cities and events.'
              : 'Loading cities and events…'}
          </p>
        )}
        <div className="concierge-actions">
          <button className="primary" disabled={searching || busy}>
            {searching ? 'Checking tickets…' : 'Find available tickets'}
          </button>
          <button type="button" disabled={searching || busy} onClick={resetFilters}>
            Reset filters
          </button>
        </div>
      </form>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="concierge-results" aria-live="polite">
          <p role="status">
            {result.options.length
              ? `${plural(result.options.length, 'option')} found. Availability can change before a hold.`
              : 'No matching tickets in the search results.'}
          </p>
          {result.limited && (
            <p className="small muted">
              Results are limited. Narrow your search to check other options.
            </p>
          )}
          <div className="cards">
            {result.options.map((option) => (
              <article className="panel" key={option.request.pool_id}>
                <h2>{option.event_title}</h2>
                <Terms option={option} />
                {option.proposal ? (
                  <button
                    disabled={busy}
                    onClick={(event) => {
                      reviewTrigger.current = event.currentTarget;
                      setSelected(option);
                    }}
                  >
                    Review hold
                  </button>
                ) : (
                  onOpenEvent && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onOpenEvent(option.event_id, option.request.performance_id)}
                    >
                      Choose seats on map
                    </button>
                  )
                )}
              </article>
            ))}
          </div>
        </div>
      )}
      {selected?.proposal && (
        <Dialog
          title="Confirm this hold"
          onClose={() => setSelected(null)}
          returnFocus={reviewTrigger.current}
        >
          <h3>{selected.event_title}</h3>
          <Terms option={selected} />
          <p className="small muted">
            Confirming reserves these exact tickets for 10 minutes if they are still available.
            Payment is a separate step.
          </p>
          <div className="dialog-actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                const option = selected;
                const proposal = selected.proposal!;
                setSelected(null);
                onReserve(proposal, option, reviewTrigger.current);
              }}
            >
              Confirm hold
            </button>
            <button type="button" disabled={busy} onClick={() => setSelected(null)}>
              Cancel
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
