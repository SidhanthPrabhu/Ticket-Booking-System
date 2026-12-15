'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  categoryLabels,
  UUID_PATTERN,
  type Profile,
  type EventSummary,
  type MapView,
  type Availability,
  type HoldView,
} from '../../../packages/contracts/src';
import { api, clearPending, domain, pending, RequestError, rupees, showTime } from './api';
import Admin from './admin';
import Dialog from './dialog';
import SeatMap from './seat-map';
import PolicyAssistant from './policy-assistant';
import ConciergePanel from './concierge';
import VerificationWidgetFrame, { type VerificationWidget } from './verification-widget-frame';
type VerificationPrompt = {
  challenge: string;
  work: (proof?: string) => Promise<void>;
  pendingKey?: string;
  widget?: VerificationWidget;
  returnFocus?: HTMLElement | null;
};
type Performance = {
  id: string;
  label: string;
  starts_at: string;
  venue_snapshot: { name: string; city: string; address_line1: string; timezone: string };
};
type Booking = {
  id: string;
  booking_reference: string;
  status: string;
  quantity: number;
  total_minor: number;
};
function EventArt({ event, hero = false }: { event: EventSummary; hero?: boolean }) {
  return (
    <div
      className={`event-art art-${event.category.toLowerCase()} ${hero ? 'hero-art' : ''}`}
      aria-hidden="true"
    >
      <span className="art-kicker">{categoryLabels[event.category]} / TICKETFLOW</span>
      <div className="art-shape shape-one" />
      <div className="art-shape shape-two" />
      <div className="art-shape shape-three" />
      <span className="art-type">
        {event.category === 'MOVIE' ? (
          <>
            the big
            <br />
            <i>picture.</i>
          </>
        ) : event.category === 'STAND_UP' ? (
          <>
            a little
            <br />
            <i>louder.</i>
          </>
        ) : (
          <>
            feel it
            <br />
            <i>live.</i>
          </>
        )}
      </span>
      <span className="art-footer">MAKE A MOMENT OF IT ↗</span>
    </div>
  );
}
export default function Home() {
  const eventTrigger = useRef<HTMLElement | null>(null);
  const [user, setUser] = useState<Profile | null>(null),
    [tab, setTab] = useState('discover');
  const [events, setEvents] = useState<EventSummary[]>([]),
    [promotions, setPromotions] = useState<EventSummary[]>([]),
    [eventCursor, setEventCursor] = useState<string | null>(null);
  const [category, setCategory] = useState(''),
    [search, setSearch] = useState(''),
    [catalogLoading, setCatalogLoading] = useState(true);
  const [dialog, setDialog] = useState<'seats' | 'checkout' | 'login' | null>(null),
    [selectedEvent, setSelectedEvent] = useState<EventSummary | null>(null);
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
  const [verification, setVerification] = useState<VerificationPrompt | null>(null);
  const [providerToken, setProviderToken] = useState('');
  const [bookings, setBookings] = useState<Booking[]>([]),
    [bookingCursor, setBookingCursor] = useState<string | null>(null);
  const [email, setEmail] = useState('buyer@example.test'),
    [password, setPassword] = useState(''),
    [name, setName] = useState(''),
    [phone, setPhone] = useState('');
  const [demoMode, setDemoMode] = useState(false),
    [envLabel, setEnvLabel] = useState('DEMO');
  const pool = map?.pools.find((p) => p.id === poolId);
  const sync = (value: { server_now: string }) =>
    setOffset(Date.parse(value.server_now) - Date.now());
  const applyUser = (u: Profile) => {
    setUser(u);
    setName(u.full_name);
    setPhone(u.phone_e164 || '');
  };
  const task = async (
    work: VerificationPrompt['work'],
    proof?: string,
    returnFocus?: HTMLElement | null,
  ) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work(proof);
      setVerification(null);
    } catch (e) {
      if (
        e instanceof RequestError &&
        e.code === 'VERIFICATION_REQUIRED' &&
        typeof e.details?.challenge === 'string'
      ) {
        const { action, widget } = e.details;
        const config = widget as Partial<VerificationWidget> | undefined;
        setProviderToken('');
        setVerification({
          challenge: e.details.challenge,
          work,
          returnFocus,
          pendingKey: e.details.action === 'hold' ? pending()?.key : undefined,
          widget:
            (action === 'hold' || action === 'login') &&
            typeof config?.site_key === 'string' &&
            typeof config.nonce === 'string' &&
            typeof config.origin === 'string'
              ? { action, site_key: config.site_key, nonce: config.nonce, origin: config.origin }
              : undefined,
        });
        return;
      }
      setVerification(null);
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
  const confirmVerification = async () => {
    if (!verification) return;
    if (verification.widget && !providerToken) return;
    setBusy(true);
    setError('');
    let proof: string;
    try {
      ({ proof } = await api<{ proof: string }>(
        `/auth/verification/${verification.widget ? 'turnstile' : 'mock'}`,
        {
          method: 'POST',
          body: JSON.stringify({
            challenge: verification.challenge,
            token: verification.widget ? providerToken : undefined,
          }),
        },
      ));
    } catch (e) {
      if (verification.widget) setProviderToken('');
      else if (e instanceof RequestError && !e.retryable) setVerification(null);
      setError(e instanceof Error ? e.message : 'Verification is temporarily unavailable.');
      setBusy(false);
      return;
    }
    await task(verification.work, proof, verification.returnFocus);
  };
  const cancelVerification = () => {
    if (busy || !verification) return;
    const operation = pending();
    // The server checked replay and rolled back this new key before sending the challenge.
    if (
      operation &&
      ['/holds', '/concierge/holds'].includes(operation.path) &&
      operation.key === verification.pendingKey
    ) {
      clearPending();
      setUncertain(false);
    }
    setError('');
    setVerification(null);
  };
  const restoreUser = useCallback(async () => {
    try {
      applyUser((await api<{ user: Profile }>('/auth/me')).user);
    } catch (e) {
      if (!(e instanceof RequestError && e.code === 'UNAUTHENTICATED')) throw e;
    }
  }, []);
  const catalogPath = useCallback(
    (cursor?: string | null) => {
      const query = new URLSearchParams();
      if (category) query.set('category', category);
      if (search.trim()) query.set('q', search.trim());
      if (cursor) query.set('cursor', cursor);
      return `/events?${query}`;
    },
    [category, search],
  );
  const loadPromotions = useCallback(
    async () => setPromotions((await api<{ items: EventSummary[] }>('/promotions')).items),
    [],
  );
  useEffect(() => {
    if (tab !== 'discover') return;
    let active = true;
    setCatalogLoading(true);
    const timer = setTimeout(() => {
      void api<{ items: EventSummary[]; next_cursor: string | null }>(catalogPath())
        .then((r) => {
          if (active) {
            setEvents(r.items);
            setEventCursor(r.next_cursor);
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setCatalogLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [catalogPath, tab]);
  useEffect(() => {
    void Promise.all([
      restoreUser(),
      loadPromotions(),
      api<{ demo_mode?: boolean; environment_label?: string }>('/auth/csrf')
        .then((meta) => {
          if (typeof meta.demo_mode === 'boolean') setDemoMode(meta.demo_mode);
          if (meta.environment_label) setEnvLabel(meta.environment_label);
        })
        .catch(() => undefined),
    ]).catch((e) => setError(e.message));
    setUncertain(!!pending());
  }, [restoreUser, loadPromotions]);
  useEffect(() => {
    if (!hold) return;
    setTick(Date.now());
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hold]);
  useEffect(() => {
    if (!user) return;
    const holdId = new URLSearchParams(window.location.search).get('hold');
    if (holdId && UUID_PATTERN.test(holdId))
      void api<HoldView>(`/holds/${encodeURIComponent(holdId)}`)
        .then((h) => {
          setHold(h);
          sync(h);
          setDialog('checkout');
        })
        .catch((e) => setError(e.message));
  }, [user?.id]);
  useEffect(() => {
    if (!performance || dialog !== 'seats') return;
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
  }, [performance?.id, dialog]);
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
  async function refreshAvailability(pid: string) {
    const a = await api<Availability>(`/performances/${pid}/availability`);
    setAvailability(a);
    sync(a);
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
  async function chooseEvent(event: EventSummary, preferredPerformanceId?: string) {
    eventTrigger.current = document.activeElement as HTMLElement;
    setSelectedEvent(event);
    setPerformance(null);
    setMap(null);
    setPerformances([]);
    setDialog('seats');
    const e = await api<EventSummary & { performances: Performance[] }>(`/events/${event.id}`);
    setSelectedEvent(e);
    setPerformances(e.performances);
    if (e.performances[0]) {
      const target =
        (preferredPerformanceId && e.performances.find((p) => p.id === preferredPerformanceId)) ||
        e.performances.find((p) => Date.parse(p.starts_at) > Date.now()) ||
        e.performances[0];
      await choosePerformance(target);
    }
  }
  async function openEventById(eventId: string, performanceId?: string) {
    const existing = events.find((item) => item.id === eventId);
    const placeholder: EventSummary = existing ?? {
      id: eventId,
      title: 'Loading show…',
      description: '',
      category: 'CONCERT',
      promoted: false,
      sponsor_name: null,
      promotion_priority: 0,
      version: 1,
    };
    await chooseEvent(placeholder, performanceId);
  }
  function acceptHold(h: HoldView) {
    setHold(h);
    sync(h);
    setDialog('checkout');
    window.history.replaceState(null, '', `/?hold=${h.hold_id}`);
  }
  async function reserve(proof?: string) {
    if (!user) {
      setDialog('login');
      return;
    }
    if (!pool || !performance) return;
    acceptHold(
      await domain<HoldView>(
        '/holds',
        {
          performance_id: performance.id,
          pool_id: pool.id,
          selection:
            pool.allocation_mode === 'SEATED'
              ? { mode: 'SEATED', quantity: seats.length, seat_ids: [...seats].sort() }
              : { mode: 'STANDING', quantity },
          expected_unit_price_minor: pool.unit_price_minor,
          currency: 'INR',
        },
        proof,
      ),
    );
  }
  async function saveProfile() {
    if (!user) throw new Error('Sign in to continue.');
    const result = await api<{ profile: Profile }>('/me/profile', {
      method: 'PUT',
      body: JSON.stringify({
        expected_profile_version: user.profile_version,
        full_name: name,
        phone_e164: phone.trim() || null,
      }),
    });
    applyUser(result.profile);
    return result.profile;
  }
  async function checkout() {
    if (!user || !hold) return;
    let profile = user;
    if (name.trim() !== user.full_name || phone.trim() !== (user.phone_e164 ?? ''))
      profile = await saveProfile();
    const b = await domain<{ booking_id: string }>(`/holds/${hold.hold_id}/checkout`, {
      expected_total_minor: hold.total_minor,
      currency: 'INR',
      expected_profile_version: profile.profile_version,
    });
    window.location.assign(`/bookings/${b.booking_id}`);
  }
  async function loadBookings(more = false) {
    const result = await api<{ items: Booking[]; next_cursor: string | null }>(
      `/bookings${more && bookingCursor ? `?cursor=${encodeURIComponent(bookingCursor)}` : ''}`,
    );
    setBookings((old) => (more ? [...old, ...result.items] : result.items));
    setBookingCursor(result.next_cursor);
    setTab('bookings');
  }
  async function resume(proof?: string) {
    const saved = pending();
    if (!saved) return;
    const result = await domain<{ booking_id?: string; hold_id?: string; stored_state?: string }>(
      saved.path,
      saved.body,
      proof,
    );
    if (result.booking_id) {
      window.location.assign(`/bookings/${result.booking_id}`);
      return;
    }
    if (saved.path.endsWith('/release')) {
      setHold(null);
      setDialog(performance ? 'seats' : null);
      window.history.replaceState(null, '', '/');
      if (performance)
        setAvailability(await api<Availability>(`/performances/${performance.id}/availability`));
      setNotice('Reservation released.');
      return;
    }
    if (result.hold_id) acceptHold(await api<HoldView>(`/holds/${result.hold_id}`));
  }
  const remaining = hold
    ? Math.max(0, Math.ceil((Date.parse(hold.expires_at) - (tick + offset)) / 1000))
    : 0;
  const messages = (
    <>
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
          </button>{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              clearPending();
              setUncertain(false);
              setError('');
            }}
          >
            Dismiss
          </button>
        </div>
      )}
    </>
  );
  const contactFields = (
    <>
      <label>
        Full name
        <input
          required
          maxLength={120}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Email
        <input readOnly value={user?.email || ''} />
      </label>
      <label>
        Phone number
        <input
          type="tel"
          required={dialog === 'checkout'}
          maxLength={64}
          autoComplete="tel"
          placeholder="+91 98765 43210"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </label>
      <p className="small muted">
        Required to book. Include your country code. This number is not SMS-verified.
      </p>
    </>
  );
  const closeDialog = () => {
    setDialog(null);
    setError('');
    setNotice('');
  };
  return (
    <>
      <header className="header">
        <a href="/" className="brand">
          <span className="brand-mark">t</span>ticketflow<span className="demo">{envLabel}</span>
        </a>
        <nav aria-label="Main navigation">
          <button
            className={`nav ${tab === 'discover' ? 'active' : ''}`}
            onClick={() => {
              setTab('discover');
              void task(loadPromotions);
            }}
          >
            Discover
          </button>
          {user ? (
            <>
              <button className="nav" onClick={() => void task(() => loadBookings())}>
                My bookings
              </button>
              <button className="nav" onClick={() => setTab('profile')}>
                Profile
              </button>
              {user.role === 'BUYER' && (
                <>
                  <button className="nav" onClick={() => setTab('concierge')}>
                    Find tickets
                  </button>
                  <button className="nav" onClick={() => setTab('policies')}>
                    Policy help
                  </button>
                </>
              )}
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
                    clearPending();
                    setUncertain(false);
                    setUser(null);
                    setHold(null);
                    setTab('discover');
                    setDialog(null);
                    window.history.replaceState(null, '', '/');
                  })
                }
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              className="primary compact"
              onClick={() => {
                setError('');
                setDialog('login');
              }}
            >
              Sign in
            </button>
          )}
        </nav>
      </header>
      <main>
        {tab === 'concierge' && user?.role === 'BUYER' && (
          <ConciergePanel
            key={user.id}
            busy={busy}
            onOpenEvent={(eventId, performanceId) =>
              void task(() => openEventById(eventId, performanceId))
            }
            onReserve={(proposal, returnFocus) =>
              void task(
                async (proof) => {
                  acceptHold(
                    await domain<HoldView>('/concierge/holds', { proposal, approved: true }, proof),
                  );
                },
                undefined,
                returnFocus,
              )
            }
          />
        )}
        {tab === 'policies' && user?.role === 'BUYER' && <PolicyAssistant key={user.id} />}
        <div className="ribbon">
          <span className="dot" /> MOVIES. MUSIC. MUCH-NEEDED LAUGHS.
          <span>Simulated payments · INR · No added fees</span>
        </div>
        {!dialog && !verification && messages}
        {hold && ['ACTIVE', 'CHECKOUT_PENDING'].includes(hold.effective_state) && (
          <div className="reservation-bar">
            <span>
              Your reservation · {hold.selection.quantity} ticket(s) · {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, '0')} left
            </span>
            <button
              onClick={() => {
                setError('');
                setDialog('checkout');
              }}
            >
              Continue reservation →
            </button>
          </div>
        )}
        {tab === 'discover' && (
          <>
            {promotions.length ? (
              <section aria-label="Featured events" className="spotlights">
                {promotions.map((e, i) => (
                  <article className={`spotlight ${i === 0 ? 'spotlight-lead' : ''}`} key={e.id}>
                    <div className="spotlight-copy">
                      <span className="feature-badge">
                        {e.sponsor_name ? `Sponsored · ${e.sponsor_name}` : 'EDITOR’S SPOTLIGHT'}
                      </span>
                      <p className="eyebrow">{categoryLabels[e.category]}</p>
                      <h1>{e.title}</h1>
                      <p>{e.description}</p>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => void task(() => chooseEvent(e))}
                      >
                        Explore {e.title} ↗
                      </button>
                    </div>
                    <EventArt event={e} hero />
                  </article>
                ))}
              </section>
            ) : (
              <section className="discovery-hero">
                <div>
                  <p className="eyebrow">STEP OUT. TUNE IN.</p>
                  <h1>
                    Good stories.
                    <br />
                    Great company.
                    <br />
                    <em>Your next moment.</em>
                  </h1>
                  <p>
                    Find a screen, a stage, or a reason to laugh.
                    <br />
                    Your place is waiting.
                  </p>
                  <a className="primary" href="#discover-events">
                    Find your next experience ↘
                  </a>
                </div>
                <div className="hero-collage" aria-hidden="true">
                  <span className="collage-disc" />
                  <span className="collage-ticket">
                    ADMIT ONE
                    <br />
                    <strong>
                      GO
                      <br />
                      LIVE.
                    </strong>
                    <small>MAKE TIME FOR A GOOD TIME</small>
                  </span>
                  <span className="collage-note">
                    A little less scrolling.
                    <br />A little more living.
                  </span>
                </div>
              </section>
            )}
            <section id="discover-events" className="discovery-section">
              <div className="section-head">
                <div>
                  <p className="eyebrow">THE BEST PLANS START HERE</p>
                  <h1>Find your kind of good time.</h1>
                </div>
                <label className="search-label">
                  <span>Search events</span>
                  <input
                    type="search"
                    maxLength={100}
                    placeholder="Search for a show…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>
              <div className="category-tabs" role="group" aria-label="Event categories">
                {[['', 'All experiences'], ...Object.entries(categoryLabels)].map(
                  ([value, label]) => (
                    <button
                      key={value}
                      aria-pressed={category === value}
                      className={category === value ? 'active' : ''}
                      onClick={() => setCategory(value)}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
              {catalogLoading ? (
                <p role="status">Finding your next experience…</p>
              ) : (
                <>
                  <div className="cards event-grid">
                    {events.map((event) => (
                      <button
                        key={event.id}
                        className="event-card"
                        disabled={busy}
                        onClick={() => void task(() => chooseEvent(event))}
                      >
                        <EventArt event={event} />
                        <div className="event-info">
                          <div className="event-meta">
                            <span className="eyebrow">{categoryLabels[event.category]}</span>
                            {event.sponsor_name && <span className="badge">Sponsored</span>}
                          </div>
                          <h2>{event.title}</h2>
                          <p className="event-description">{event.description}</p>
                          <p className="small muted">
                            {event.next_starts_at
                              ? showTime(event.next_starts_at)
                              : 'See performances'}
                            {event.city ? ` · ${event.city}` : ''}
                          </p>
                          <div className="event-bottom">
                            <strong>
                              {event.from_price_minor != null
                                ? `From ${rupees(event.from_price_minor)}`
                                : 'View tickets'}
                            </strong>
                            <span className="text-link">Explore the show ↗</span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                  {!events.length && (
                    <div className="empty-state">
                      <h2>No shows found.</h2>
                      <p>Try another category or search term.</p>
                      <button
                        onClick={() => {
                          setSearch('');
                          setCategory('');
                        }}
                      >
                        Show all experiences
                      </button>
                    </div>
                  )}
                  {eventCursor && (
                    <button
                      className="load-more"
                      disabled={busy}
                      onClick={() =>
                        void task(async () => {
                          const r = await api<{
                            items: EventSummary[];
                            next_cursor: string | null;
                          }>(catalogPath(eventCursor));
                          setEvents((old) => [...old, ...r.items]);
                          setEventCursor(r.next_cursor);
                        })
                      }
                    >
                      More events
                    </button>
                  )}
                </>
              )}
            </section>
          </>
        )}
        {tab === 'profile' && user && (
          <section className="panel narrow">
            <p className="eyebrow">YOUR DETAILS</p>
            <h1>Contact profile</h1>
            <p>New bookings save a copy of your contact details.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void task(async () => {
                  await saveProfile();
                  setNotice('Profile saved.');
                });
              }}
            >
              {contactFields}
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
            {!bookings.length && (
              <div className="empty-state">
                <h2>Your next good memory starts here.</h2>
                <button onClick={() => setTab('discover')}>Discover events</button>
              </div>
            )}
            <div className="cards">
              {bookings.map((b) => (
                <a className="panel booking-card" key={b.id} href={`/bookings/${b.id}`}>
                  <span className="badge">{b.status}</span>
                  <h2>{b.booking_reference}</h2>
                  <p>
                    {b.quantity} ticket(s) · {rupees(b.total_minor)}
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
        <footer>
          <span className="brand">ticketflow</span>
          <span>Make time for a good time.</span>
          <span>Payments are simulated · No real charges</span>
        </footer>
      </main>
      {verification && (
        <Dialog
          title="Verify this request"
          onClose={cancelVerification}
          returnFocus={verification.returnFocus}
          descriptionId="verification-instructions"
        >
          {verification.widget ? (
            <>
              <p id="verification-instructions">Complete Cloudflare verification to continue.</p>
              <VerificationWidgetFrame
                key={verification.widget.nonce}
                widget={verification.widget}
                onToken={setProviderToken}
                onError={() => {
                  setProviderToken('');
                  setError('The verification widget could not finish. Start verification again.');
                }}
              />
              <p role="status">{providerToken ? 'Verification complete. Choose Continue.' : ''}</p>
              <button
                disabled={busy}
                onClick={() => void task(verification.work, undefined, verification.returnFocus)}
              >
                Start verification again
              </button>
            </>
          ) : (
            <p id="verification-instructions">
              This test simulates verification before the original request continues.
            </p>
          )}
          {error && (
            <div role="alert" className="alert">
              {error}
            </div>
          )}
          <button
            type="button"
            className="primary"
            disabled={busy || Boolean(verification.widget && !providerToken)}
            onClick={() => void confirmVerification()}
          >
            {verification.widget ? 'Continue' : 'Complete test verification'}
          </button>
        </Dialog>
      )}
      {dialog === 'login' && !verification && (
        <Dialog title="Welcome to TicketFlow" onClose={closeDialog}>
          {messages}
          <p>Sign in to reserve tickets and manage your bookings.</p>
          {demoMode && (
            <div className="panel" style={{ marginBottom: '1rem' }}>
              <p className="small muted" style={{ marginTop: 0 }}>
                Exploring the portfolio demo? Sign in immediately as the fictional buyer account.
              </p>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void task(async (proof) => {
                    const r = await api<{ user: Profile }>('/auth/demo-buyer', {
                      method: 'POST',
                      body: '{}',
                      headers: proof ? { 'X-Human-Verification': proof } : undefined,
                    });
                    applyUser(r.user);
                    setPassword('');
                    setDialog(performance ? 'seats' : null);
                  })
                }
              >
                Continue as Demo Buyer (1-click) →
              </button>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void task(async (proof) => {
                const r = await api<{ user: Profile }>('/auth/login', {
                  method: 'POST',
                  body: JSON.stringify({ email, password }),
                  headers: proof ? { 'X-Human-Verification': proof } : undefined,
                });
                applyUser(r.user);
                setPassword('');
                setDialog(performance ? 'seats' : null);
              });
            }}
          >
            <label>
              Email
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy}>
              Sign in →
            </button>
          </form>
        </Dialog>
      )}
      {dialog === 'seats' && !verification && (
        <Dialog
          title="Choose your spot"
          wide
          onClose={closeDialog}
          returnFocus={eventTrigger.current}
        >
          {messages}
          <div className="event-dialog-intro">
            <div>
              <p className="eyebrow">{selectedEvent && categoryLabels[selectedEvent.category]}</p>
              <h2>{selectedEvent?.title}</h2>
              <p>{selectedEvent?.description}</p>
            </div>
            <span className="step-chip">01 / SELECT TICKETS</span>
          </div>
          {!map || !performance ? (
            <p role="status">
              {busy ? 'Loading performances and seating…' : 'No performances available.'}
            </p>
          ) : (
            <>
              <div className="performance-toolbar">
                <p>
                  <strong>{performance.venue_snapshot.name}</strong>
                  <br />
                  <span className="muted">
                    {performance.venue_snapshot.address_line1} · {performance.venue_snapshot.city}
                  </span>
                </p>
                <label>
                  Performance
                  <select
                    value={performance.id}
                    disabled={busy}
                    onChange={(e) => {
                      const p = performances.find((p) => p.id === e.target.value);
                      if (p) void task(() => choosePerformance(p));
                    }}
                  >
                    {performances.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} · {showTime(p.starts_at, p.venue_snapshot.timezone)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="booking-workspace">
                <div className="map-panel">
                  <div className="pool-legend" aria-label="Ticket tiers">
                    {map.pools.map((p) => (
                      <button
                        key={p.id}
                        className={`tier ${poolId === p.id ? 'selected-tier' : ''}`}
                        aria-pressed={poolId === p.id}
                        disabled={busy}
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
                  <SeatMap
                    map={map}
                    availability={availability}
                    poolId={poolId}
                    selected={seats}
                    onSeat={(id) => {
                      if (busy) return;
                      if (seats.includes(id)) setSeats((old) => old.filter((s) => s !== id));
                      else if (seats.length < 6) setSeats((old) => [...old, id]);
                      else setError('Choose at most six seats.');
                    }}
                  />
                  <div className="state-legend">
                    <span>□ Available</span>
                    <span>▣ Selected</span>
                    <span>× Held / booked</span>
                  </div>
                  <p className="small muted">
                    Choose one tier per reservation. Scroll within the map to see every row.
                  </p>
                </div>
                <aside className="panel order">
                  <p className="eyebrow">YOUR SELECTION</p>
                  <h2>{pool?.tier_label || 'Choose a tier'}</h2>
                  <p>{pool?.section_label}</p>
                  {pool && (
                    <>
                      <p className="small muted">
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
                        <>
                          <p className="selection-text" aria-live="polite">
                            {seats.length
                              ? map.seats
                                  .filter((s) => seats.includes(s.id))
                                  .map((s) => `${s.row_label}${s.seat_label}`)
                                  .join(', ')
                              : 'Select your seats on the map.'}
                          </p>
                          <button disabled={busy || !seats.length} onClick={() => setSeats([])}>
                            Clear selection
                          </button>
                        </>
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
                          busy ||
                          uncertain ||
                          (pool.allocation_mode === 'SEATED' && !seats.length) ||
                          user?.role === 'ADMIN'
                        }
                        onClick={() => void task(reserve)}
                      >
                        {user ? 'Reserve tickets' : 'Sign in to reserve'} →
                      </button>
                      {user?.role === 'ADMIN' && (
                        <p className="small">Use a buyer account to book tickets.</p>
                      )}
                    </>
                  )}
                </aside>
              </div>
            </>
          )}
        </Dialog>
      )}
      {dialog === 'checkout' && hold && !verification && (
        <Dialog title="Review your reservation" onClose={closeDialog}>
          {messages}
          <span className="step-chip">02 / CONTACT & CHECKOUT</span>
          <div className="checkout-summary">
            <h2>
              {hold.section_label} · {hold.selection.quantity} ticket(s)
            </h2>
            <strong>{rupees(hold.total_minor)}</strong>
            <p>
              {hold.tier_label} · {hold.effective_state}
            </p>
            {hold.effective_state === 'ACTIVE' && (
              <p className="countdown" aria-label="Time remaining">
                {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')} remaining
              </p>
            )}
          </div>
          {hold.booking_id ? (
            <a className="primary" href={`/bookings/${hold.booking_id}`}>
              View booking →
            </a>
          ) : hold.effective_state === 'ACTIVE' && remaining > 0 && user ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void task(checkout);
              }}
            >
              <h3>Booking contact</h3>
              {contactFields}
              <p className="small muted">
                Review your details before continuing. Payment is simulated; no money is charged.
              </p>
              <button className="primary" disabled={busy || uncertain}>
                Confirm contact & simulate payment
              </button>
              <div className="form-row">
                <button
                  type="button"
                  disabled={busy || uncertain}
                  onClick={() =>
                    void task(async () => {
                      await domain(`/holds/${hold.hold_id}/release`, {});
                      setHold(await api<HoldView>(`/holds/${hold.hold_id}`));
                      window.history.replaceState(null, '', '/');
                      setDialog(performance ? 'seats' : null);
                      if (performance) await refreshAvailability(performance.id);
                    })
                  }
                >
                  Release reservation
                </button>
                <button type="button" disabled={busy} onClick={() => void task(restoreUser)}>
                  Refresh contact details
                </button>
              </div>
            </form>
          ) : (
            <div className="empty-state">
              <p>This reservation is no longer available for checkout.</p>
              <button onClick={closeDialog}>Back to events</button>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
