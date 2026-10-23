'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  Profile,
  EventSummary,
  MapView,
  Availability,
  HoldView,
} from '../../../packages/contracts/src';
import { api, domain, pending, RequestError, rupees, showTime } from './api';
import Admin from './admin';
type Performance = {
  id: string;
  label: string;
  starts_at: string;
  venue_snapshot: { name: string; city: string; timezone: string };
};
export default function Home() {
  const [user, setUser] = useState<Profile | null>(null),
    [tab, setTab] = useState('discover'),
    [events, setEvents] = useState<EventSummary[]>([]),
    [eventCursor, setEventCursor] = useState<string | null>(null);
  const [performances, setPerformances] = useState<Performance[]>([]),
    [performance, setPerformance] = useState<Performance | null>(null),
    [map, setMap] = useState<MapView | null>(null),
    [availability, setAvailability] = useState<Availability | null>(null);
  const [poolId, setPoolId] = useState(''),
    [seats, setSeats] = useState<string[]>([]),
    [quantity, setQuantity] = useState(1),
    [hold, setHold] = useState<HoldView | null>(null);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [tick, setTick] = useState(Date.now()),
    [offset, setOffset] = useState(0),
    [uncertain, setUncertain] = useState(false);
  const [bookings, setBookings] = useState<
      {
        id: string;
        booking_reference: string;
        status: string;
        quantity: number;
        total_minor: number;
      }[]
    >([]),
    [bookingCursor, setBookingCursor] = useState<string | null>(null);
  const [email, setEmail] = useState('buyer@example.test'),
    [password, setPassword] = useState(''),
    [name, setName] = useState(''),
    [phone, setPhone] = useState('');
  const pool = map?.pools.find((p) => p.id === poolId),
    available = new Map(availability?.seats.map((s) => [s.id, s.state]) ?? []);
  const sync = (value: { server_now: string }) =>
    setOffset(Date.parse(value.server_now) - Date.now());
  const task = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The request failed.');
      if (
        e instanceof RequestError &&
        ['SEATS_UNAVAILABLE', 'INSUFFICIENT_CAPACITY'].includes(e.code) &&
        performance
      )
        await refreshAvailability(performance.id).catch(() => undefined);
    } finally {
      setBusy(false);
      setUncertain(!!pending());
    }
  };
  const loadCatalog = useCallback(async () => {
    const result = await api<{ items: EventSummary[]; next_cursor: string | null }>('/events');
    setEvents(result.items);
    setEventCursor(result.next_cursor);
  }, []);
  const restoreUser = useCallback(async () => {
    try {
      const result = await api<{ user: Profile }>('/auth/me');
      setUser(result.user);
      setName(result.user.full_name);
      setPhone(result.user.phone_e164 || '');
    } catch (e) {
      if (!(e instanceof RequestError && e.code === 'UNAUTHENTICATED')) throw e;
    }
  }, []);
  const refreshAvailability = async (pid: string) => {
    const a = await api<Availability>(`/performances/${pid}/availability`);
    setAvailability(a);
    sync(a);
  };
  useEffect(() => {
    void Promise.all([loadCatalog(), restoreUser()]).catch((e) => setError(e.message));
    setUncertain(!!pending());
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [loadCatalog, restoreUser]);
  useEffect(() => {
    if (!user) return;
    const holdId = new URLSearchParams(window.location.search).get('hold');
    if (holdId)
      void api<HoldView>(`/holds/${holdId}`)
        .then((h) => {
          setHold(h);
          sync(h);
        })
        .catch((e) => setError(e.message));
  }, [user?.id]);
  useEffect(() => {
    if (!performance) return;
    let active = true;
    const timer = setInterval(() => {
      void api<Availability>(`/performances/${performance.id}/availability`)
        .then((a) => {
          if (active) {
            setAvailability(a);
            sync(a);
          }
        })
        .catch(() => {
          if (active)
            setNotice('Availability refresh paused. Reserve will check current inventory.');
        });
    }, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [performance?.id]);
  useEffect(() => {
    if (!hold || !['ACTIVE', 'CHECKOUT_PENDING'].includes(hold.stored_state)) return;
    let active = true;
    const timer = setInterval(() => {
      void api<HoldView>(`/holds/${hold.hold_id}`)
        .then((h) => {
          if (active) {
            setHold(h);
            sync(h);
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hold?.hold_id, hold?.stored_state]);
  async function chooseEvent(eventId: string) {
    const e = await api<{ performances: Performance[] }>(`/events/${eventId}`);
    setPerformances(e.performances);
    if (e.performances[0]) await choosePerformance(e.performances[0]);
  }
  async function choosePerformance(p: Performance) {
    const [layout, a] = await Promise.all([
      api<MapView>(`/performances/${p.id}/map`),
      api<Availability>(`/performances/${p.id}/availability`),
    ]);
    setPerformance(p);
    setMap(layout);
    setAvailability(a);
    sync(a);
    setPoolId(layout.pools[0]?.id || '');
    setSeats([]);
    setQuantity(1);
  }
  function acceptHold(h: HoldView) {
    setHold(h);
    sync(h);
    window.history.replaceState(null, '', `/?hold=${h.hold_id}`);
  }
  async function reserve() {
    if (!pool || !performance) return;
    const selection =
      pool.allocation_mode === 'SEATED'
        ? { mode: 'SEATED', quantity: seats.length, seat_ids: [...seats].sort() }
        : { mode: 'STANDING', quantity };
    acceptHold(
      await domain<HoldView>('/holds', {
        performance_id: performance.id,
        pool_id: pool.id,
        selection,
        expected_unit_price_minor: pool.unit_price_minor,
        currency: 'INR',
      }),
    );
  }
  async function loadBookings(more = false) {
    const result = await api<{ items: typeof bookings; next_cursor: string | null }>(
      `/bookings${more && bookingCursor ? `?cursor=${bookingCursor}` : ''}`,
    );
    setBookings((old) => (more ? [...old, ...result.items] : result.items));
    setBookingCursor(result.next_cursor);
    setTab('bookings');
  }
  async function resume() {
    const saved = pending();
    if (!saved) return;
    const result = await domain<any>(saved.path, saved.body);
    if (result.booking_id) window.location.assign(`/bookings/${result.booking_id}`);
    else if (result.hold_id) {
      const h = await api<HoldView>(`/holds/${result.hold_id}`);
      acceptHold(h);
      setNotice('Pending request resolved.');
    }
  }
  const remaining = hold
    ? Math.max(0, Math.ceil((Date.parse(hold.expires_at) - (tick + offset)) / 1000))
    : 0;
  return (
    <>
      <header className="header">
        <a href="/" className="brand">
          <span className="brand-mark">t</span>ticketflow<span className="demo">LOCAL DEMO</span>
        </a>
        <nav aria-label="Main navigation">
          <button
            className={tab === 'discover' ? 'nav active' : 'nav'}
            onClick={() => setTab('discover')}
          >
            Discover
          </button>
          {user && (
            <>
              <button className="nav" onClick={() => void task(() => loadBookings())}>
                My bookings
              </button>
              <button className="nav" onClick={() => setTab('profile')}>
                Profile
              </button>
              {user.role === 'ADMIN' && (
                <button className="nav" onClick={() => setTab('admin')}>
                  Manage events
                </button>
              )}
              <button
                className="nav"
                onClick={() =>
                  void task(async () => {
                    await api('/auth/logout', { method: 'POST', body: '{}' });
                    sessionStorage.removeItem('tf_pending');
                    setUser(null);
                    setHold(null);
                    setTab('discover');
                    window.history.replaceState(null, '', '/');
                  })
                }
              >
                Sign out
              </button>
            </>
          )}
        </nav>
      </header>
      <main>
        <div className="ribbon">
          <span className="dot" /> A place for the moments that move you{' '}
          <span>Simulated payments · INR · No added fees</span>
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
        {uncertain && (
          <div className="alert">
            A request is awaiting resolution.{' '}
            <button disabled={busy} onClick={() => void task(resume)}>
              Retry pending request
            </button>
          </div>
        )}
        {!user && (
          <section className="login panel">
            <div>
              <p className="eyebrow">YOUR NEXT EXPERIENCE</p>
              <h1>
                Find your place.
                <br />
                <em>Feel every moment.</em>
              </h1>
              <p>Browse the show, pick your spot, and make it an evening.</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void task(async () => {
                  const result = await api<{ user: Profile }>('/auth/login', {
                    method: 'POST',
                    body: JSON.stringify({ email, password }),
                  });
                  setUser(result.user);
                  setName(result.user.full_name);
                  setPhone(result.user.phone_e164 || '');
                  setPassword('');
                });
              }}
            >
              <h2>Welcome to TicketFlow</h2>
              <p>Sign in with a locally seeded demo account.</p>
              <label>
                Email
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Sign in <span>↗</span>
              </button>
            </form>
          </section>
        )}
        {tab === 'profile' && user && (
          <section className="panel narrow">
            <p className="eyebrow">YOUR DETAILS</p>
            <h1>Contact profile</h1>
            <p>Checkout saves a copy of these details for your booking.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void task(async () => {
                  const result = await api<{ profile: Profile }>('/me/profile', {
                    method: 'PUT',
                    body: JSON.stringify({
                      expected_profile_version: user.profile_version,
                      full_name: name,
                      phone_e164: phone.trim() || null,
                    }),
                  });
                  setUser(result.profile);
                  setPhone(result.profile.phone_e164 || '');
                  setNotice('Profile saved.');
                });
              }}
            >
              <label>
                Full name
                <input
                  required
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                Email
                <input readOnly value={user.email} />
              </label>
              <label>
                Phone (optional, unverified)
                <input
                  type="tel"
                  placeholder="+91…"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Save details
              </button>
              <button type="button" onClick={() => void task(restoreUser)}>
                Reload current profile
              </button>
            </form>
          </section>
        )}
        {tab === 'bookings' && (
          <section>
            <p className="eyebrow">YOUR EXPERIENCES</p>
            <h1>My bookings</h1>
            {!bookings.length && <p>No checkouts yet. Choose a show to begin.</p>}
            <div className="cards">
              {bookings.map((b) => (
                <a className="panel booking-card" key={b.id} href={`/bookings/${b.id}`}>
                  <span className="badge">{b.status}</span>
                  <h2>{b.booking_reference}</h2>
                  <p>
                    {b.quantity} ticket{b.quantity > 1 ? 's' : ''} · {rupees(b.total_minor)}
                  </p>
                  <span>View booking ↗</span>
                </a>
              ))}
            </div>
            {bookingCursor && (
              <button disabled={busy} onClick={() => void task(() => loadBookings(true))}>
                Load more bookings
              </button>
            )}
          </section>
        )}
        {tab === 'admin' && user?.role === 'ADMIN' && <Admin />}
        {tab === 'discover' && (
          <>
            <section className="section-head">
              <div>
                <p className="eyebrow">GOOD TIMES, UP AHEAD</p>
                <h1>Something to look forward to.</h1>
              </div>
              <span className="muted">Live, together.</span>
            </section>
            <div className="cards">
              {events.map((event, i) => (
                <button
                  key={event.id}
                  className="event-card"
                  disabled={busy}
                  onClick={() => void task(() => chooseEvent(event.id))}
                >
                  <div className={`poster poster-${i % 3}`} aria-hidden="true">
                    <span className="poster-category">{event.category || 'LIVE EXPERIENCE'}</span>
                    <div className="orbit orbit-one" />
                    <div className="orbit orbit-two" />
                    <div className="orbit orbit-three" />
                    <span className="poster-word">
                      in
                      <br />
                      <i>motion.</i>
                    </span>
                    <span className="poster-foot">A TICKETFLOW EXPERIENCE ↗</span>
                  </div>
                  <div className="event-info">
                    <p className="eyebrow">{event.category || 'Experience'}</p>
                    <h2>{event.title}</h2>
                    <p>{event.description}</p>
                    <span className="text-link">Explore the show ↗</span>
                  </div>
                </button>
              ))}
            </div>
            {eventCursor && (
              <button
                disabled={busy}
                onClick={() =>
                  void task(async () => {
                    const r = await api<{ items: EventSummary[]; next_cursor: string | null }>(
                      `/events?cursor=${eventCursor}`,
                    );
                    setEvents((old) => [...old, ...r.items]);
                    setEventCursor(r.next_cursor);
                  })
                }
              >
                More events
              </button>
            )}
            {performance && map && (
              <section className="booking-workspace">
                <div className="map-panel panel">
                  <div className="section-head">
                    <div>
                      <p className="eyebrow">MAKE YOURSELF A PART OF IT</p>
                      <h2>Choose your spot</h2>
                      <p>
                        {performance.venue_snapshot.name} · {performance.venue_snapshot.city}
                      </p>
                    </div>
                    <label className="performance-picker">
                      Performance
                      <select
                        value={performance.id}
                        onChange={(e) => {
                          const p = performances.find((p) => p.id === e.target.value);
                          if (p) void task(() => choosePerformance(p));
                        }}
                      >
                        {performances.map((p) => (
                          <option key={p.id} value={p.id}>
                            {showTime(p.starts_at, p.venue_snapshot.timezone)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="pool-legend" aria-label="Ticket tiers">
                    {map.pools.map((p) => (
                      <button
                        key={p.id}
                        className={poolId === p.id ? 'tier selected-tier' : 'tier'}
                        onClick={() => {
                          setPoolId(p.id);
                          setSeats([]);
                          setQuantity(1);
                        }}
                      >
                        <span style={{ background: p.color_hex }} className="swatch" />
                        {p.tier_label} · {p.section_label}
                        <strong>{rupees(p.unit_price_minor)}</strong>
                      </button>
                    ))}
                  </div>
                  <div
                    className="seat-map"
                    style={{ aspectRatio: `${map.map_width}/${map.map_height}` }}
                  >
                    <svg viewBox={`0 0 ${map.map_width} ${map.map_height}`} aria-hidden="true">
                      <rect {...map.stage_geometry} rx="12" fill="#e4e7e3" />
                      <text
                        x={map.stage_geometry.x + map.stage_geometry.width / 2}
                        y={map.stage_geometry.y + map.stage_geometry.height / 2 + 5}
                        textAnchor="middle"
                        className="stage-label"
                      >
                        {map.stage_label}
                      </text>
                      {map.pools.map((p) => (
                        <g key={p.id}>
                          <rect
                            {...p.geometry}
                            rx="16"
                            fill={p.allocation_mode === 'STANDING' ? '#e7f1ec' : '#f7f5fa'}
                            stroke={poolId === p.id ? p.color_hex : '#deded7'}
                            strokeDasharray={p.allocation_mode === 'STANDING' ? '6 5' : undefined}
                          />
                          {p.allocation_mode === 'STANDING' && (
                            <text
                              x={p.geometry.x + p.geometry.width / 2}
                              y={p.geometry.y + p.geometry.height / 2 + 6}
                              textAnchor="middle"
                            >
                              {p.tier_label} · {p.allocation_mode}
                            </text>
                          )}
                        </g>
                      ))}
                    </svg>
                    {map.seats.map((s) => {
                      const selected = seats.includes(s.id),
                        state = available.get(s.id) || 'AVAILABLE',
                        currentPool = map.pools.find((p) => p.id === s.pool_id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          className={`seat ${selected ? 'chosen' : ''} ${state !== 'AVAILABLE' ? 'unavailable' : ''}`}
                          style={{
                            left: `${(s.x / map.map_width) * 100}%`,
                            top: `${(s.y / map.map_height) * 100}%`,
                            borderColor: currentPool?.color_hex,
                          }}
                          aria-label={`${currentPool?.tier_label} row ${s.row_label} seat ${s.seat_label}, ${selected ? 'selected' : state.toLowerCase()}`}
                          aria-pressed={selected}
                          disabled={busy || state !== 'AVAILABLE'}
                          onClick={() => {
                            if (s.pool_id !== poolId) {
                              setPoolId(s.pool_id);
                              setSeats([s.id]);
                            } else if (selected) setSeats((old) => old.filter((v) => v !== s.id));
                            else if (seats.length < 6) setSeats((old) => [...old, s.id]);
                            else setError('Choose at most six seats.');
                          }}
                        >
                          {state === 'AVAILABLE' ? `${s.row_label}${s.seat_label}` : '×'}
                        </button>
                      );
                    })}
                  </div>
                  <div className="state-legend">
                    <span>□ Available</span>
                    <span>▣ Selected</span>
                    <span>× Held / booked</span>
                  </div>
                  <p className="muted small">
                    Selecting a seat marks your choice. Reserve tickets to hold the full selection.
                  </p>
                </div>
                <aside className="panel order">
                  <p className="eyebrow">YOUR EVENING, YOUR WAY</p>
                  <h2>{pool?.tier_label || 'Select a tier'}</h2>
                  <p>{pool?.section_label}</p>
                  {pool && (
                    <>
                      <p className="muted">
                        {availability?.pools.find((p) => p.id === pool.id)?.available ?? '…'}{' '}
                        currently available
                      </p>
                      {pool.allocation_mode === 'STANDING' ? (
                        <label>
                          Number of tickets
                          <select
                            value={quantity}
                            onChange={(e) => setQuantity(Number(e.target.value))}
                          >
                            {[1, 2, 3, 4, 5, 6].map((n) => (
                              <option key={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <div>
                          <p className="selection-text" aria-live="polite">
                            {seats.length
                              ? map.seats
                                  .filter((s) => seats.includes(s.id))
                                  .map((s) => `${s.row_label}${s.seat_label}`)
                                  .join(', ')
                              : 'Choose your numbered seats on the map.'}
                          </p>
                          <button
                            type="button"
                            disabled={busy || !seats.length}
                            onClick={() => setSeats([])}
                          >
                            Clear selection
                          </button>
                        </div>
                      )}
                      <div className="total">
                        <span>
                          {pool.allocation_mode === 'SEATED' ? seats.length : quantity} ticket(s)
                        </span>
                        <strong>
                          {rupees(
                            pool.unit_price_minor *
                              (pool.allocation_mode === 'SEATED' ? seats.length : quantity),
                          )}
                        </strong>
                      </div>
                      <p className="small muted">
                        No added fees. Up to six tickets per performance.
                      </p>
                      <button
                        className="primary"
                        disabled={
                          !user || busy || (pool.allocation_mode === 'SEATED' && !seats.length)
                        }
                        onClick={() => void task(reserve)}
                      >
                        Reserve tickets <span>→</span>
                      </button>
                      {!user && <p className="small">Sign in above to reserve.</p>}
                    </>
                  )}
                </aside>
              </section>
            )}
            {hold && (
              <section className="panel hold-panel" aria-label="Your current hold">
                <div>
                  <p className="eyebrow">YOUR RESERVATION</p>
                  <h2>
                    {hold.section_label} · {hold.selection.quantity} ticket(s)
                  </h2>
                  <p>
                    Status: <strong>{hold.effective_state}</strong> · {rupees(hold.total_minor)}
                  </p>
                  {hold.effective_state === 'ACTIVE' && remaining > 0 && (
                    <p className="countdown" aria-label="Time remaining">
                      {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}{' '}
                      remaining
                    </p>
                  )}
                  <p className="small muted">
                    The original deadline applies throughout checkout. A late payment can expire and
                    require simulated compensation.
                  </p>
                </div>
                <div className="hold-actions">
                  {hold.booking_id ? (
                    <a className="primary" href={`/bookings/${hold.booking_id}`}>
                      View booking →
                    </a>
                  ) : (
                    hold.effective_state === 'ACTIVE' &&
                    remaining > 0 && (
                      <>
                        <div className="contact-review">
                          <strong>Booking contact</strong>
                          <p>
                            {user?.full_name}
                            <br />
                            {user?.email}
                            <br />
                            {user?.phone_e164 || 'No phone supplied'}
                          </p>
                        </div>
                        <button
                          className="primary"
                          disabled={busy || !user}
                          onClick={() =>
                            void task(async () => {
                              const b = await domain<{ booking_id: string }>(
                                `/holds/${hold.hold_id}/checkout`,
                                {
                                  expected_total_minor: hold.total_minor,
                                  currency: 'INR',
                                  expected_profile_version: user!.profile_version,
                                },
                              );
                              window.location.assign(`/bookings/${b.booking_id}`);
                            })
                          }
                        >
                          Confirm contact & simulate payment
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void task(async () => {
                              await domain(`/holds/${hold.hold_id}/release`, {});
                              setHold(await api<HoldView>(`/holds/${hold.hold_id}`));
                              if (performance) await refreshAvailability(performance.id);
                            })
                          }
                        >
                          Release reservation
                        </button>
                        <button disabled={busy} onClick={() => void task(restoreUser)}>
                          Refresh contact details
                        </button>
                      </>
                    )
                  )}
                </div>
              </section>
            )}
          </>
        )}
        <footer>
          <span className="brand">ticketflow</span>
          <span>Built for the moments in between.</span>
          <span>Local demo · Payments are simulated</span>
        </footer>
      </main>
    </>
  );
}
