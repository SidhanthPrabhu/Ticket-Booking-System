'use client';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { api, showTime, paise, rupees } from './api';
import {
  categoryLabels,
  type Configuration,
  type EventSummary,
  type Venue,
  type MapView,
} from '../../../packages/contracts/src';
import { arcLayout } from '../../../packages/contracts/src/layout';
import Dialog from './dialog';
import SeatMap from './seat-map';
import { IconPlus, plural, statusLabel } from './ui';

const Forecast = dynamic(() => import('./forecast'), {
  loading: () => <p role="status">Loading sales forecasts…</p>,
});
type Draft = Configuration & { id: string; status: string; configuration_version: number };
type DeskBooking = {
  id: string;
  created_at: string;
  booking_reference: string;
  buyer_id: string;
  status: string;
  quantity: number;
  total_minor: number;
  contact_name: string;
  contact_email: string;
  contact_phone_e164: string | null;
  performance_label: string;
  starts_at: string;
  payment_status: string;
  compensation_status: string | null;
  items: {
    section: string;
    tier: string;
    row: string | null;
    seat: string | null;
    quantity: number;
  }[];
};
type Summary = {
  bookings: number;
  pending: number;
  confirmed: number;
  confirmed_tickets: number;
  confirmed_total_minor: number;
};
const emptyVenue = {
  name: '',
  address_line1: '',
  address_line2: '',
  city: '',
  region: '',
  postal_code: '',
  country_code: 'IN',
  timezone: 'Asia/Kolkata',
  venue_type: 'AUDITORIUM',
};
const venueLabels: Record<string, string> = {
  AUDITORIUM: 'Auditorium',
  CINEMA: 'Cinema',
  CLUB: 'Club / comedy room',
  OPEN_AIR: 'Open-air venue',
};
const localInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export default function Admin() {
  const [view, setView] = useState('events'),
    [events, setEvents] = useState<EventSummary[]>([]),
    [venues, setVenues] = useState<Venue[]>([]),
    [eventId, setEventId] = useState(''),
    [drafts, setDrafts] = useState<Draft[]>([]);
  const [eventCursor, setEventCursor] = useState<string | null>(null),
    [venueCursor, setVenueCursor] = useState<string | null>(null);
  const [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [category, setCategory] = useState<keyof typeof categoryLabels>('CONCERT'),
    [language, setLanguage] = useState('English'),
    [coverImageUrl, setCoverImageUrl] = useState('');
  const [promoted, setPromoted] = useState(false),
    [sponsor, setSponsor] = useState(''),
    [priority, setPriority] = useState(0);
  const [publishCandidate, setPublishCandidate] = useState<Draft | null>(null);
  const [venueId, setVenueId] = useState(''),
    [starts, setStarts] = useState(''),
    [duration, setDuration] = useState(120),
    [performanceLabel, setPerformanceLabel] = useState('Evening show');
  const [seated, setSeated] = useState(48),
    [vip, setVip] = useState(16),
    [standing, setStanding] = useState(40),
    [perRow, setPerRow] = useState(8);
  const [vipPrice, setVipPrice] = useState('1500'),
    [standardPrice, setStandardPrice] = useState('1000'),
    [standingPrice, setStandingPrice] = useState('750'),
    [editingDraft, setEditingDraft] = useState<Draft | null>(null);
  const [venueSearch, setVenueSearch] = useState(''),
    [venueType, setVenueType] = useState(''),
    [venueForm, setVenueForm] = useState(emptyVenue),
    [editingVenue, setEditingVenue] = useState<Venue | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [operations, setOperations] = useState<Record<string, any> | null>(null);
  const [rows, setRows] = useState<DeskBooking[]>([]),
    [summary, setSummary] = useState<Summary | null>(null),
    [deskCursor, setDeskCursor] = useState<string | null>(null),
    [deskPerformance, setDeskPerformance] = useState(''),
    [deskStatus, setDeskStatus] = useState(''),
    [deskQuery, setDeskQuery] = useState(''),
    [deskLoaded, setDeskLoaded] = useState(false);
  const currentEvent = events.find((e) => e.id === eventId);
  const filteredVenues = venues.filter(
    (v) =>
      (!venueType || v.venue_type === venueType) &&
      `${v.name} ${v.city}`.toLowerCase().includes(venueSearch.toLowerCase()),
  );
  const task = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };
  const load = async () => {
    const [ev, v, ops] = await Promise.all([
      api<{ items: EventSummary[]; next_cursor: string | null }>('/admin/events?limit=100'),
      api<{ items: Venue[]; next_cursor: string | null }>('/admin/venues?limit=100'),
      api<Record<string, { count: number; oldest_age_seconds: number | null }>>(
        '/admin/operations',
      ),
    ]);
    if (eventId && !ev.items.some((e) => e.id === eventId))
      ev.items.push(await api<EventSummary>(`/admin/events/${eventId}`));
    if (venueId && !v.items.some((venue) => venue.id === venueId))
      v.items.push(await api<Venue>(`/admin/venues/${venueId}`));
    setEvents(ev.items);
    setEventCursor(ev.next_cursor);
    setVenues(v.items);
    setVenueCursor(v.next_cursor);
    setVenueId((old) => old || v.items[0]?.id || '');
    const { request_id, ...counts } = ops;
    setOperations(counts);
    return ev.items;
  };
  const loadDrafts = async (eid: string) => {
    const r = await api<{ items: Draft[] }>(`/admin/events/${eid}/performances`);
    setDrafts(r.items);
  };
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('view');
    if (raw && ['events', 'bookings', 'venues', 'operations', 'forecast'].includes(raw)) {
      setView(raw);
    }
    void load().catch((e) => setError(e.message));
  }, []);
  function switchView(nextView: string) {
    setView(nextView);
    setError('');
    setNotice('');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'admin');
      if (nextView === 'events') url.searchParams.delete('view');
      else url.searchParams.set('view', nextView);
      window.history.replaceState(null, '', `/?${url.searchParams.toString()}`);
    }
  }
  function populateEvent(e?: EventSummary) {
    setTitle(e?.title || '');
    setDescription(e?.description || '');
    setCategory(e?.category || 'CONCERT');
    setLanguage(e?.language || 'English');
    setCoverImageUrl(e?.cover_image_url || '');
    setPromoted(e?.promoted || false);
    setSponsor(e?.sponsor_name || '');
    setPriority(e?.promotion_priority || 0);
  }
  async function selectEvent(eid: string) {
    setEventId(eid);
    populateEvent(events.find((e) => e.id === eid));
    setEditingDraft(null);
    setDeskPerformance('');
    setRows([]);
    setSummary(null);
    setDeskLoaded(false);
    if (eid) await loadDrafts(eid);
    else setDrafts([]);
  }
  const layout = useMemo(() => {
    try {
      return {
        value: arcLayout(
          {
            seated,
            vip,
            standing,
            seatsPerRow: perRow,
            vipPrice: paise(vipPrice),
            standardPrice: paise(standardPrice),
            standingPrice: paise(standingPrice),
            stageLabel: category === 'MOVIE' ? 'SCREEN' : 'STAGE',
          },
          () => crypto.randomUUID(),
        ),
        error: '',
      };
    } catch (e) {
      return { value: null, error: e instanceof Error ? e.message : 'Invalid layout' };
    }
  }, [seated, vip, standing, perRow, vipPrice, standardPrice, standingPrice, category]);
  const preview: MapView | null = layout.value
    ? {
        ...layout.value,
        performance_id: 'preview',
        layout_version: 1,
        pools: layout.value.sections.map((s) => {
          const t = layout.value!.tiers.find((t) => t.id === s.tier_id)!;
          return {
            id: s.pool_id,
            section_id: s.id,
            tier_id: t.id,
            section_label: s.label,
            tier_label: t.label,
            color_hex: t.color_hex,
            allocation_mode: s.allocation_mode,
            unit_price_minor: s.unit_price_minor,
            currency: s.currency,
            capacity: s.capacity,
            geometry: s.geometry,
          };
        }),
        seats: layout.value.sections.flatMap((s) =>
          s.seats.map((seat) => ({ ...seat, pool_id: s.pool_id })),
        ),
      }
    : null;
  async function savePerformance() {
    if (!layout.value) throw new Error(layout.error);
    const begin = new Date(starts),
      open = new Date(),
      close = new Date(begin.getTime() - 60000);
    if (close <= open)
      throw new Error('Choose a performance start at least two minutes in the future.');
    const cfg: Configuration = {
      ...layout.value,
      venue_id: venueId,
      label: performanceLabel,
      starts_at: begin.toISOString(),
      ends_at: new Date(begin.getTime() + duration * 60000).toISOString(),
      sales_open_at: open.toISOString(),
      sales_close_at: close.toISOString(),
    };
    await api(
      editingDraft
        ? `/admin/performances/${editingDraft.id}/configuration`
        : `/admin/events/${eventId}/performances`,
      {
        method: editingDraft ? 'PUT' : 'POST',
        body: JSON.stringify(
          editingDraft
            ? { ...cfg, expected_configuration_version: editingDraft.configuration_version }
            : cfg,
        ),
      },
    );
    setEditingDraft(null);
    await loadDrafts(eventId);
    setNotice('Draft saved. Review the seating and schedule before publishing.');
  }
  function editDraft(d: Draft) {
    setEditingDraft(d);
    setVenueId(d.venue_id);
    setStarts(localInput(d.starts_at));
    setPerformanceLabel(d.label || '');
    setDuration(
      d.ends_at ? Math.round((Date.parse(d.ends_at) - Date.parse(d.starts_at)) / 60000) : 120,
    );
    const vipTier = d.tiers.find((t) => t.label === 'VIP');
    setSeated(
      d.sections.filter((s) => s.allocation_mode === 'SEATED').reduce((n, s) => n + s.capacity, 0),
    );
    setVip(d.sections.filter((s) => s.tier_id === vipTier?.id).reduce((n, s) => n + s.capacity, 0));
    setStanding(
      d.sections
        .filter((s) => s.allocation_mode === 'STANDING')
        .reduce((n, s) => n + s.capacity, 0),
    );
    setVipPrice(
      String((d.sections.find((s) => s.tier_id === vipTier?.id)?.unit_price_minor ?? 150000) / 100),
    );
    setStandardPrice(
      String(
        (d.sections.find((s) => s.allocation_mode === 'SEATED' && s.tier_id !== vipTier?.id)
          ?.unit_price_minor ?? 100000) / 100,
      ),
    );
    const rowCounts = new Map<string, number>();
    for (const s of d.sections) {
      if (s.allocation_mode !== 'SEATED') continue;
      for (const seat of s.seats) {
        const key = `${s.id}:${seat.row_label}`;
        rowCounts.set(key, (rowCounts.get(key) ?? 0) + 1);
      }
    }
    const maxPerRow = Math.max(0, ...rowCounts.values());
    if (maxPerRow >= 4 && maxPerRow <= 24) setPerRow(maxPerRow);
    setStandingPrice(
      String(
        (d.sections.find((s) => s.allocation_mode === 'STANDING')?.unit_price_minor ?? 75000) / 100,
      ),
    );
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document
      .getElementById('performance-builder')
      ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }
  async function loadDesk(
    more = false,
    overrides?: { eventId?: string; performanceId?: string },
  ) {
    const targetEventId = overrides?.eventId ?? eventId;
    const targetPerformance = overrides?.performanceId ?? deskPerformance;
    if (!targetEventId) {
      setRows([]);
      return;
    }
    const q = new URLSearchParams({ limit: '20' });
    if (targetPerformance) q.set('performance_id', targetPerformance);
    if (deskStatus) q.set('status', deskStatus);
    if (deskQuery.trim()) q.set('q', deskQuery.trim());
    if (more && deskCursor) q.set('cursor', deskCursor);
    const r = await api<{ items: DeskBooking[]; summary: Summary; next_cursor: string | null }>(
      `/admin/events/${targetEventId}/bookings?${q}`,
    );
    setRows((old) => (more ? [...old, ...r.items] : r.items));
    setSummary(r.summary);
    setDeskCursor(r.next_cursor);
    setDeskLoaded(true);
  }
  const eventPicker = (
    <label>
      Event
      <select
        required
        disabled={busy}
        value={eventId}
        onChange={(e) => void task(() => selectEvent(e.target.value))}
      >
        <option value="">Choose an event</option>
        {events.map((e) => (
          <option key={e.id} value={e.id}>
            {e.title} · {categoryLabels[e.category]}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="admin-studio">
      <div className="section-head">
        <div>
          <h1>Box office studio</h1>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void task(async () => {
              const list = await load();
              if (eventId) {
                populateEvent(list.find((e) => e.id === eventId));
                await loadDrafts(eventId);
              }
              setDeskLoaded(false);
            })
          }
        >
          Reload lists &amp; operations
        </button>
      </div>
      <div className="studio-tabs" role="group" aria-label="Admin workspace">
        {[
          ['events', 'Event studio'],
          ['bookings', 'Booking desk'],
          ['venues', 'Venues'],
          ['operations', 'Operations'],
          ['forecast', 'Forecasts'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            className={view === id ? 'active' : ''}
            onClick={() => switchView(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <div role="alert" className="alert">
          {error}
        </div>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {(view === 'events' || view === 'bookings') && (
        <div className="studio-selector">
          {eventPicker}
          {eventCursor && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void task(async () => {
                  const r = await api<{ items: EventSummary[]; next_cursor: string | null }>(
                    `/admin/events?limit=100&cursor=${encodeURIComponent(eventCursor)}`,
                  );
                  setEvents((old) =>
                    Array.from(
                      new Map([...old, ...r.items].map((item) => [item.id, item])).values(),
                    ),
                  );
                  setEventCursor(r.next_cursor);
                })
              }
            >
              Load more events
            </button>
          )}
          {view === 'events' && (
            <button type="button" disabled={busy} onClick={() => void task(() => selectEvent(''))}>
              <IconPlus />
              New event
            </button>
          )}
        </div>
      )}
      {view === 'events' && (
        <>
          <div className={`admin-grid ${eventId ? '' : 'admin-grid-single'}`}>
            <form
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                void task(async () => {
                  const trimmedCover = coverImageUrl.trim();
                  const body = {
                    title,
                    description,
                    category,
                    language: language.trim() || null,
                    cover_image_url: trimmedCover || null,
                  };
                  const result = await api<{ id: string }>(
                    eventId ? `/admin/events/${eventId}` : '/admin/events',
                    {
                      method: eventId ? 'PUT' : 'POST',
                      body: JSON.stringify(
                        eventId ? { ...body, expected_version: currentEvent!.version } : body,
                      ),
                    },
                  );
                  const list = await load();
                  setEventId(result.id);
                  populateEvent(list.find((e) => e.id === result.id));
                  await loadDrafts(result.id);
                  setNotice(
                    eventId ? 'Event details saved.' : 'Event created. Add a performance next.',
                  );
                });
              }}
            >
              <h2>{eventId ? 'Event details' : 'Create an event'}</h2>
              <label>
                Title
                <input
                  required
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <div className="form-row">
                <label>
                  Category
                  <select
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value as typeof category);
                      if (e.target.value === 'MOVIE') setStanding(0);
                    }}
                  >
                    {Object.entries(categoryLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Language
                  <input
                    maxLength={60}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Description
                <textarea
                  required
                  maxLength={10000}
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <label>
                Cover image URL (optional)
                <input
                  type="url"
                  maxLength={2048}
                  placeholder="https://…"
                  value={coverImageUrl}
                  onChange={(e) => setCoverImageUrl(e.target.value)}
                />
              </label>
              {coverImageUrl.trim().startsWith('http') && (
                <div className="cover-preview">
                  <img src={coverImageUrl.trim()} alt="" referrerPolicy="no-referrer" />
                  <span className="small muted">Cover image preview</span>
                </div>
              )}
              <button className="primary" disabled={busy}>
                {eventId ? 'Save event details' : 'Create event'}
              </button>
            </form>
            {eventId && (
              <form
                className="panel"
                onSubmit={(e) => {
                  e.preventDefault();
                  void task(async () => {
                    await api(`/admin/events/${eventId}/promotion`, {
                      method: 'PUT',
                      body: JSON.stringify({
                        expected_version: currentEvent!.version,
                        promoted,
                        sponsor_name: promoted && sponsor.trim() ? sponsor.trim() : null,
                        promotion_priority: priority,
                      }),
                    });
                    const list = await load();
                    populateEvent(list.find((e) => e.id === eventId));
                    setNotice(
                      'Promotion saved. Published upcoming shows appear in the homepage spotlight.',
                    );
                  });
                }}
              >
                <h2>Homepage spotlight</h2>
                <p className="muted">
                  Promote a published, upcoming show in the homepage spotlight. Sponsored shows
                  clearly name the sponsor.
                </p>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={promoted}
                    onChange={(e) => setPromoted(e.target.checked)}
                  />
                  Feature this event
                </label>
                <label>
                  Sponsor name (optional)
                  <input
                    disabled={!promoted}
                    maxLength={120}
                    placeholder="Leave empty for an editorial feature"
                    value={sponsor}
                    onChange={(e) => setSponsor(e.target.value)}
                  />
                </label>
                <label>
                  Banner priority
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                  />
                </label>
                <p className="small muted">
                  Higher priority appears first. Up to six featured events are displayed.
                </p>
                <button className="primary" disabled={busy || !eventId}>
                  Save promotion
                </button>
              </form>
            )}
          </div>
          {eventId && (
            <>
              <form
                id="performance-builder"
                className="panel performance-builder"
                onSubmit={(e) => {
                  e.preventDefault();
                  void task(savePerformance);
                }}
              >
                <div className="section-head">
                  <div>
                    <h2>{editingDraft ? 'Edit draft performance' : 'Add a performance'}</h2>
                    <p className="muted">Build your seating, review the preview, then publish.</p>
                  </div>
                  {editingDraft && (
                    <button type="button" onClick={() => setEditingDraft(null)}>
                      Cancel draft editing
                    </button>
                  )}
                </div>
                <div className="builder-grid">
                  <div>
                    <label>
                      Performance label
                      <input
                        required
                        maxLength={120}
                        value={performanceLabel}
                        onChange={(e) => setPerformanceLabel(e.target.value)}
                      />
                    </label>
                    <label>
                      Venue
                      <select required value={venueId} onChange={(e) => setVenueId(e.target.value)}>
                        {venues.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} · {v.city} · {venueLabels[v.venue_type]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" onClick={() => switchView('venues')}>
                      Browse or add venues
                    </button>
                    <div className="form-row">
                      <label>
                        Starts (your local time)
                        <input
                          type="datetime-local"
                          required
                          value={starts}
                          onChange={(e) => setStarts(e.target.value)}
                        />
                      </label>
                      <label>
                        Duration (minutes)
                        <input
                          type="number"
                          min={15}
                          max={1440}
                          required
                          value={duration}
                          onChange={(e) => setDuration(Number(e.target.value))}
                        />
                      </label>
                    </div>
                    <p className="small muted">
                      Sales open when saved and close one minute before the start. Venue timezone:{' '}
                      {venues.find((v) => v.id === venueId)?.timezone}.
                    </p>
                  </div>
                  <div>
                    <div className="form-row">
                      <label>
                        Total numbered seats
                        <input
                          type="number"
                          min={0}
                          max={1000}
                          required
                          value={seated}
                          onChange={(e) => setSeated(Number(e.target.value))}
                        />
                      </label>
                      <label>
                        VIP seats
                        <input
                          type="number"
                          min={0}
                          max={seated}
                          required
                          value={vip}
                          onChange={(e) => setVip(Number(e.target.value))}
                        />
                      </label>
                      <label>
                        Seats per row
                        <input
                          type="number"
                          min={4}
                          max={24}
                          required
                          value={perRow}
                          onChange={(e) => setPerRow(Number(e.target.value))}
                        />
                      </label>
                    </div>
                    <p className="small muted">
                      {Math.max(0, seated - vip)} standard seats. Set VIP to 0 for an all-standard
                      layout.
                    </p>
                    <div className="form-row">
                      <label>
                        VIP price (₹)
                        <input
                          type="number"
                          min={0}
                          max={10000000}
                          step="0.01"
                          required
                          value={vipPrice}
                          onChange={(e) => setVipPrice(e.target.value)}
                        />
                      </label>
                      <label>
                        Standard price (₹)
                        <input
                          type="number"
                          min={0}
                          max={10000000}
                          step="0.01"
                          required
                          value={standardPrice}
                          onChange={(e) => setStandardPrice(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="form-row">
                      <label>
                        Standing capacity
                        <input
                          type="number"
                          min={0}
                          max={1000000}
                          required
                          value={standing}
                          onChange={(e) => setStanding(Number(e.target.value))}
                        />
                      </label>
                      <label>
                        Standing price (₹)
                        <input
                          type="number"
                          min={0}
                          max={10000000}
                          step="0.01"
                          required
                          value={standingPrice}
                          onChange={(e) => setStandingPrice(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>
                </div>
                <details className="layout-preview" open>
                  <summary>
                    Arc seating preview · {seated} seats + {standing} standing
                  </summary>
                  {preview ? <SeatMap map={preview} preview /> : <p role="alert">{layout.error}</p>}
                </details>
                <div className="builder-submit">
                  <p className="small muted">
                    Prices, schedule and inventory freeze when published. Editing a draft
                    regenerates its seat IDs.
                  </p>
                  <button className="primary" disabled={busy || !layout.value}>
                    {editingDraft ? 'Save layout & schedule' : 'Create draft performance'}
                  </button>
                </div>
              </form>
              <h2>Review performances</h2>
              {!drafts.length && (
                <p className="empty-state">No performances yet. Create your first draft above.</p>
              )}
              {drafts.map((d) => (
                <article key={d.id} className="panel draft">
                  <div>
                    <span className="badge">
                      {d.status} · VERSION {d.configuration_version}
                    </span>
                    <h3>{d.label}</h3>
                    <p>
                      {showTime(d.starts_at)} · {venues.find((v) => v.id === d.venue_id)?.name}
                    </p>
                    <p>
                      {d.sections
                        .map((s) => `${s.label}: ${s.capacity} at ${rupees(s.unit_price_minor)}`)
                        .join(' / ')}
                    </p>
                  </div>
                  {d.status === 'DRAFT' ? (
                    <div className="draft-actions">
                      <button disabled={busy} onClick={() => editDraft(d)}>
                        Edit layout &amp; schedule
                      </button>
                      <button
                        className="primary"
                        disabled={busy || editingDraft?.id === d.id}
                        onClick={() => setPublishCandidate(d)}
                      >
                        Publish performance
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        switchView('bookings');
                        setDeskPerformance(d.id);
                        void task(() => loadDesk(false, { eventId, performanceId: d.id }));
                      }}
                    >
                      View bookings
                    </button>
                  )}
                </article>
              ))}
            </>
          )}
        </>
      )}
      {view === 'venues' && (
        <div className="admin-grid">
          <section>
            <div className="section-head">
              <h2>Venues</h2>
              <button
                onClick={() => {
                  setEditingVenue(null);
                  setVenueForm(emptyVenue);
                }}
              >
                <IconPlus />
                New venue
              </button>
            </div>
            <label>
              Search venues
              <input
                type="search"
                placeholder="Name or city"
                value={venueSearch}
                onChange={(e) => setVenueSearch(e.target.value)}
              />
            </label>
            <label>
              Venue type filter
              <select value={venueType} onChange={(e) => setVenueType(e.target.value)}>
                <option value="">All venue types</option>
                {Object.entries(venueLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="venue-list">
              {filteredVenues.map((v) => (
                <article className="panel venue-card" key={v.id}>
                  <span className="badge">{venueLabels[v.venue_type]}</span>
                  <h3>{v.name}</h3>
                  <p>
                    {v.address_line1}
                    {v.address_line2 ? `, ${v.address_line2}` : ''}
                    <br />
                    {v.city}, {v.region} {v.postal_code} · {v.country_code}
                    <br />
                    <span className="small muted">{v.timezone}</span>
                  </p>
                  <div className="form-row">
                    <button
                      onClick={() => {
                        setEditingVenue(v);
                        setVenueForm({
                          ...emptyVenue,
                          ...v,
                          address_line2: v.address_line2 || '',
                          region: v.region || '',
                          postal_code: v.postal_code || '',
                        });
                      }}
                    >
                      Edit venue
                    </button>
                    <button
                      onClick={() => {
                        setVenueId(v.id);
                        setView('events');
                      }}
                    >
                      Use this venue
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {!filteredVenues.length && <p>No venues match. Add a venue or change the filter.</p>}
            {venueCursor && (
              <button
                disabled={busy}
                onClick={() =>
                  void task(async () => {
                    const r = await api<{ items: Venue[]; next_cursor: string | null }>(
                      `/admin/venues?limit=100&cursor=${encodeURIComponent(venueCursor)}`,
                    );
                    setVenues((old) =>
                      Array.from(
                        new Map([...old, ...r.items].map((item) => [item.id, item])).values(),
                      ),
                    );
                    setVenueCursor(r.next_cursor);
                  })
                }
              >
                Load more venues
              </button>
            )}
          </section>
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              void task(async () => {
                const {
                  name,
                  address_line1,
                  address_line2,
                  city,
                  region,
                  postal_code,
                  country_code,
                  timezone,
                  venue_type,
                } = venueForm;
                const body = {
                  name,
                  address_line1,
                  address_line2: address_line2.trim() || null,
                  city,
                  region: region.trim() || null,
                  postal_code: postal_code.trim() || null,
                  country_code: country_code.toUpperCase(),
                  timezone,
                  venue_type,
                };
                const v = await api<Venue>(
                  editingVenue ? `/admin/venues/${editingVenue.id}` : '/admin/venues',
                  {
                    method: editingVenue ? 'PUT' : 'POST',
                    body: JSON.stringify(
                      editingVenue ? { ...body, expected_version: editingVenue.version } : body,
                    ),
                  },
                );
                await load();
                setVenueId(v.id);
                setEditingVenue(v);
                setNotice('Venue saved. Existing published venue snapshots are preserved.');
              });
            }}
          >
            <h2>{editingVenue ? 'Edit venue' : 'Add a venue'}</h2>
            {[
              ['name', 'Venue name', 160],
              ['address_line1', 'Street address', 200],
              ['address_line2', 'Address line 2 (optional)', 200],
              ['city', 'City', 100],
              ['region', 'State / region (optional)', 100],
              ['postal_code', 'Postal code (optional)', 20],
              ['country_code', 'Country code', 2],
              ['timezone', 'IANA timezone', 80],
            ].map(([key, label, max]) => (
              <label key={key}>
                {label}
                <input
                  required={!['address_line2', 'region', 'postal_code'].includes(String(key))}
                  maxLength={Number(max)}
                  value={venueForm[key as keyof typeof venueForm]}
                  onChange={(e) => setVenueForm((old) => ({ ...old, [key]: e.target.value }))}
                />
              </label>
            ))}
            <label>
              Venue type
              <select
                value={venueForm.venue_type}
                onChange={(e) => setVenueForm((old) => ({ ...old, venue_type: e.target.value }))}
              >
                {Object.entries(venueLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <p className="small muted">
              Use a two-letter country code and timezone such as Asia/Kolkata. Capacity and seating
              are configured per performance.
            </p>
            <button className="primary" disabled={busy}>
              Save venue
            </button>
          </form>
        </div>
      )}
      {view === 'bookings' && (
        <section>
          <h2>Booking desk</h2>
          <p className="muted">
            Buyer details below are the contact snapshot saved at checkout. Revenue is simulated.
          </p>
          <form
            className="desk-filters"
            onSubmit={(e) => {
              e.preventDefault();
              void task(() => loadDesk());
            }}
          >
            <label>
              Performance filter
              <select
                value={deskPerformance}
                onChange={(e) => {
                  setDeskPerformance(e.target.value);
                  setDeskLoaded(false);
                }}
              >
                <option value="">All performances</option>
                {drafts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} · {showTime(d.starts_at)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Booking status
              <select
                value={deskStatus}
                onChange={(e) => {
                  setDeskStatus(e.target.value);
                  setDeskLoaded(false);
                }}
              >
                <option value="">All statuses</option>
                {['PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Search buyers or reference
              <input
                type="search"
                maxLength={100}
                value={deskQuery}
                onChange={(e) => {
                  setDeskQuery(e.target.value);
                  setDeskLoaded(false);
                }}
              />
            </label>
            <button className="primary" disabled={busy || !eventId}>
              View bookings
            </button>
          </form>
          {summary && deskLoaded && (
            <div className="desk-metrics">
              <div>
                <span>Bookings</span>
                <strong>{summary.bookings}</strong>
              </div>
              <div>
                <span>Awaiting payment</span>
                <strong>{summary.pending}</strong>
              </div>
              <div>
                <span>Confirmed tickets</span>
                <strong>{summary.confirmed_tickets}</strong>
              </div>
              <div>
                <span>Confirmed value</span>
                <strong>{rupees(summary.confirmed_total_minor)}</strong>
              </div>
            </div>
          )}
          <p className="small muted">
            Totals cover the selected event/performance. Status and buyer search filter the list
            below.
          </p>
          {!deskLoaded ? (
            <p className="empty-state">
              Choose an event and select View bookings to load current records.
            </p>
          ) : (
            <>
              <div className="booking-desk-list">
                {rows.map((b) => (
                  <details className="panel desk-booking" key={b.id}>
                    <summary>
                      <span>
                        <strong>{b.contact_name}</strong>
                        <small>{b.booking_reference}</small>
                      </span>
                      <span>
                        {plural(b.quantity, 'ticket')} · {rupees(b.total_minor)}
                      </span>
                      <span className={`badge status-${b.status.toLowerCase()}`}>
                        {statusLabel(b.status)}
                      </span>
                      <span>Details</span>
                    </summary>
                    <div className="desk-detail">
                      <div>
                        <h3>Booking contact</h3>
                        <p>
                          {b.contact_name}
                          <br />
                          <a href={`mailto:${b.contact_email}`}>{b.contact_email}</a>
                          <br />
                          {b.contact_phone_e164 ? (
                            <a href={`tel:${b.contact_phone_e164}`}>{b.contact_phone_e164}</a>
                          ) : (
                            'Not supplied (historical booking)'
                          )}
                        </p>
                        <p className="small muted">
                          Buyer ID: {b.buyer_id}
                          <br />
                          Booked {showTime(b.created_at)}
                        </p>
                      </div>
                      <div>
                        <h3>{b.performance_label || 'Performance'}</h3>
                        <p>{showTime(b.starts_at)}</p>
                        <ul>
                          {b.items?.map((item, i) => (
                            <li key={i}>
                              {item.tier} · {item.section} ·{' '}
                              {item.row ? `${item.row}${item.seat}` : `${item.quantity} standing`}
                            </li>
                          ))}
                        </ul>
                        <p>
                          Payment: {b.payment_status}
                          {b.compensation_status ? ` · Compensation: ${b.compensation_status}` : ''}
                        </p>
                      </div>
                    </div>
                  </details>
                ))}
              </div>
              {!rows.length && <p className="empty-state">No bookings match these filters.</p>}
              {deskCursor && (
                <button disabled={busy} onClick={() => void task(() => loadDesk(true))}>
                  Load more bookings
                </button>
              )}
            </>
          )}
        </section>
      )}
      {view === 'forecast' && <Forecast />}
      {view === 'operations' && (
        <>
          <h2>Recovery backlog</h2>
          <dl className="status-grid">
            {Object.entries(operations || {})
              .filter(([k, v]) => k !== 'telemetry' && v && typeof v === 'object' && 'count' in v)
              .map(([name, v]) => (
                <div key={name}>
                  <dt>{name.replaceAll('_', ' ')}</dt>
                  <dd>
                    {v.count} · oldest {Math.round(v.oldest_age_seconds || 0)}s
                  </dd>
                </div>
              ))}
          </dl>
          {operations?.telemetry && (
            <>
              <h2>Runtime telemetry & DB pool</h2>
              <dl className="status-grid">
                <div>
                  <dt>HTTP responses</dt>
                  <dd>
                    {operations.telemetry.http.requests_total} total (
                    {operations.telemetry.http.status_2xx} 2xx ·{' '}
                    {operations.telemetry.http.status_429} 429 ·{' '}
                    {operations.telemetry.http.status_5xx} 5xx)
                  </dd>
                </div>
                <div>
                  <dt>Request budgets</dt>
                  <dd>
                    {operations.telemetry.budgets.admitted} admitted ·{' '}
                    {operations.telemetry.budgets.throttled} throttled (catalog:{' '}
                    {operations.telemetry.budgets.catalog_mode})
                  </dd>
                </div>
                <div>
                  <dt>Human verification ({operations.telemetry.verification.mode})</dt>
                  <dd>
                    {operations.telemetry.verification.challenges_issued} challenges ·{' '}
                    {operations.telemetry.verification.proofs_consumed} consumed ·{' '}
                    {operations.telemetry.verification.provider_errors} errors
                  </dd>
                </div>
                <div>
                  <dt>Policy help</dt>
                  <dd>
                    {operations.telemetry.policy.extractive_answers} extractive ·{' '}
                    {operations.telemetry.policy.synthesized_answers} synthesized ·{' '}
                    {operations.telemetry.policy.abstentions} abstained
                  </dd>
                </div>
                <div>
                  <dt>PostgreSQL pool</dt>
                  <dd>
                    {operations.telemetry.db_pool.total} total · {operations.telemetry.db_pool.idle}{' '}
                    idle · {operations.telemetry.db_pool.waiting} waiting
                  </dd>
                </div>
              </dl>
            </>
          )}
        </>
      )}
      {publishCandidate && (
        <Dialog
          title="Confirm performance publication"
          onClose={() => setPublishCandidate(null)}
        >
          <p>
            Publishing <strong>{publishCandidate.label}</strong> ({showTime(publishCandidate.starts_at)})
            permanently freezes its schedule, ticket prices, and seating layout.
          </p>
          <p className="small muted">
            {publishCandidate.sections
              .map((s) => `${s.label}: ${s.capacity} at ${rupees(s.unit_price_minor)}`)
              .join(' · ')}
          </p>
          <div className="dialog-actions">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => {
                const candidate = publishCandidate;
                setPublishCandidate(null);
                void task(async () => {
                  await api(`/admin/performances/${candidate.id}/publish`, {
                    method: 'POST',
                    body: JSON.stringify({
                      expected_configuration_version: candidate.configuration_version,
                    }),
                  });
                  await loadDrafts(eventId);
                  setNotice('Performance published. Schedule, prices and layout are frozen.');
                });
              }}
            >
              Confirm &amp; publish
            </button>
            <button type="button" disabled={busy} onClick={() => setPublishCandidate(null)}>
              Cancel
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
