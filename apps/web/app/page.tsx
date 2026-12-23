'use client';
import dynamic from 'next/dynamic';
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
import Dialog from './dialog';
import SeatMap from './seat-map';
import { IconChevronLeft, IconChevronRight, IconMenu, plural, statusLabel, tierColor } from './ui';
import VerificationWidgetFrame, { type VerificationWidget } from './verification-widget-frame';

const Admin = dynamic(() => import('./admin'), {
  loading: () => <p role="status">Loading box office studio…</p>,
});
const PolicyAssistant = dynamic(() => import('./policy-assistant'), {
  loading: () => <p role="status">Loading policy help…</p>,
});
const ConciergePanel = dynamic(() => import('./concierge'), {
  loading: () => <p role="status">Loading ticket finder…</p>,
});

type TabKey = 'discover' | 'bookings' | 'profile' | 'concierge' | 'policies' | 'admin';
const VALID_TABS = new Set<TabKey>([
  'discover',
  'bookings',
  'profile',
  'concierge',
  'policies',
  'admin',
]);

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
type HoldContext = {
  eventId?: string;
  eventTitle?: string;
  venueName?: string;
  venueCity?: string;
  startsAt?: string;
  timezone?: string;
  seatLabels?: string[];
};

const categoryFormats: Record<EventSummary['category'], string> = {
  MOVIE: 'Cinema screening',
  CONCERT: 'Live concert',
  STAND_UP: 'Stand-up comedy',
};

function saveHoldContext(holdId: string, ctx: HoldContext) {
  try {
    sessionStorage.setItem(`tf_hold_ctx_${holdId}`, JSON.stringify(ctx));
  } catch {
    /* Storage may be unavailable in restricted contexts. */
  }
}

function loadHoldContext(holdId: string): HoldContext | null {
  try {
    const raw = sessionStorage.getItem(`tf_hold_ctx_${holdId}`);
    return raw ? (JSON.parse(raw) as HoldContext) : null;
  } catch {
    return null;
  }
}

function resolveCrispImageUrl(url: string | null | undefined, hero: boolean): string | null {
  if (!url) return null;
  if (hero && url.startsWith('https://image.tmdb.org/t/p/w780/')) {
    return url.replace('/t/p/w780/', '/t/p/w1280/');
  }
  if (url.startsWith('https://image.tmdb.org/t/p/w500/')) {
    return url.replace('/t/p/w500/', '/t/p/w780/');
  }
  return url;
}

function EventBill({
  event,
  hero = false,
  badge = null,
}: {
  event: EventSummary;
  hero?: boolean;
  badge?: string | null;
}) {
  const imageUrl = resolveCrispImageUrl(event.cover_image_url, hero);
  const hasPhoto = Boolean(imageUrl);
  const imgRef = useRef<HTMLImageElement>(null);
  const [isPortrait, setIsPortrait] = useState(false);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setIsPortrait(img.naturalHeight > img.naturalWidth * 1.05);
    } else {
      setIsPortrait(false);
    }
  }, [imageUrl]);

  return (
    <div
      className={`event-bill bill-${event.category.toLowerCase()} ${hero ? 'hero-bill' : ''} ${hasPhoto ? 'has-photo' : ''}`}
      aria-hidden="true"
    >
      {hasPhoto ? (
        <>
          {isPortrait && (
            <img
              src={imageUrl!}
              alt=""
              className="bill-photo-backdrop"
              loading={hero ? 'eager' : 'lazy'}
              decoding="async"
              referrerPolicy="no-referrer"
            />
          )}
          <img
            ref={imgRef}
            src={imageUrl!}
            alt=""
            className={`bill-photo ${isPortrait ? 'bill-photo-contain' : ''}`}
            loading={hero ? 'eager' : 'lazy'}
            decoding={hero ? 'sync' : 'async'}
            fetchPriority={hero ? 'high' : undefined}
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              const img = e.currentTarget;
              setIsPortrait(img.naturalHeight > img.naturalWidth * 1.05);
            }}
          />
          <div className="bill-photo-scrim" />
          {(!hero || badge) && (
            <div className="bill-photo-overlay">
              {!hero && <span className="bill-cat-pill">{categoryLabels[event.category]}</span>}
              {badge && (
                <span className={`bill-promo-pill ${badge === 'Sponsored' ? 'is-sponsored' : ''}`}>
                  {badge}
                </span>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="playbill-frame">
          <div className="bill-top">
            <span>{categoryLabels[event.category]}</span>
            <span>{badge || event.city || 'Box office'}</span>
          </div>
          <div className="playbill-headline">{event.title}</div>
          <div className="playbill-foot">
            <span>
              {event.next_starts_at
                ? showTime(event.next_starts_at)
                : categoryFormats[event.category]}
            </span>
            <span>
              {event.from_price_minor != null ? `From ${rupees(event.from_price_minor)}` : 'INR'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const eventTrigger = useRef<HTMLElement | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [tab, setTab] = useState<TabKey>('discover');
  const [menuOpen, setMenuOpen] = useState(false);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [promotions, setPromotions] = useState<EventSummary[]>([]);
  const [promotionsLoaded, setPromotionsLoaded] = useState(false);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [eventCursor, setEventCursor] = useState<string | null>(null);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogSlow, setCatalogSlow] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogNonce, setCatalogNonce] = useState(0);
  const [dialog, setDialog] = useState<'seats' | 'checkout' | 'login' | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<EventSummary | null>(null);
  const [performances, setPerformances] = useState<Performance[]>([]);
  const [performance, setPerformance] = useState<Performance | null>(null);
  const [map, setMap] = useState<MapView | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [poolId, setPoolId] = useState('');
  const [seats, setSeats] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [hold, setHold] = useState<HoldView | null>(null);
  const [holdContext, setHoldContext] = useState<HoldContext | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(Date.now());
  const [offset, setOffset] = useState(0);
  const [uncertain, setUncertain] = useState(false);
  const [verification, setVerification] = useState<VerificationPrompt | null>(null);
  const [providerToken, setProviderToken] = useState('');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingCursor, setBookingCursor] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [demoMode, setDemoMode] = useState(false);
  const [countdownAnnouncement, setCountdownAnnouncement] = useState('');
  const announcedMilestones = useRef<Set<number>>(new Set());

  const pool = map?.pools.find((p) => p.id === poolId);
  const sync = (value: { server_now: string }) =>
    setOffset(Date.parse(value.server_now) - Date.now());
  const applyUser = (u: Profile) => {
    setUser(u);
    setName(u.full_name);
    setPhone(u.phone_e164 || '');
  };

  const navigateTab = useCallback((next: TabKey, pushHistory = true) => {
    setTab(next);
    setMenuOpen(false);
    if (!pushHistory || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (next === 'discover') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    if (next !== 'admin') url.searchParams.delete('view');
    const qs = url.searchParams.toString();
    window.history.pushState(null, '', qs ? `/?${qs}` : '/');
  }, []);

  useEffect(() => {
    const readTabFromUrl = () => {
      const raw = new URLSearchParams(window.location.search).get('tab') as TabKey | null;
      if (raw && VALID_TABS.has(raw)) setTab(raw);
      else setTab('discover');
    };
    readTabFromUrl();
    window.addEventListener('popstate', readTabFromUrl);
    return () => window.removeEventListener('popstate', readTabFromUrl);
  }, []);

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
      query.set('limit', '6');
      if (category) query.set('category', category);
      if (search.trim()) query.set('q', search.trim());
      if (cursor) query.set('cursor', cursor);
      return `/events?${query}`;
    },
    [category, search],
  );

  const loadPromotions = useCallback(async () => {
    setPromotions((await api<{ items: EventSummary[] }>('/promotions')).items);
    setPromotionsLoaded(true);
  }, []);

  useEffect(() => {
    if (tab !== 'discover') return;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    setCatalogLoading(true);
    setCatalogSlow(false);
    setCatalogError('');
    const slowTimer = setTimeout(() => {
      if (active) setCatalogSlow(true);
    }, 3500);
    const fetchCatalog = (attempt: number) => {
      void api<{ items: EventSummary[]; next_cursor: string | null }>(catalogPath())
        .then((r) => {
          if (!active) return;
          setEvents(r.items);
          setEventCursor(r.next_cursor);
          setCatalogError('');
          clearTimeout(slowTimer);
          setCatalogLoading(false);
          setCatalogSlow(false);
        })
        .catch((e) => {
          if (!active) return;
          const retryable =
            !(e instanceof RequestError) || e.retryable || e.code === 'DEPENDENCY_UNAVAILABLE';
          if (retryable && attempt < 15) {
            setCatalogSlow(true);
            retryTimer = setTimeout(() => fetchCatalog(attempt + 1), 3500);
            return;
          }
          clearTimeout(slowTimer);
          setCatalogLoading(false);
          setCatalogSlow(false);
          setCatalogError(e instanceof Error ? e.message : 'Unable to load shows.');
        });
    };
    const timer = setTimeout(() => fetchCatalog(0), 180);
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(slowTimer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [catalogPath, catalogNonce, tab]);

  useEffect(() => {
    let active = true;
    let promoRetry: ReturnType<typeof setTimeout> | undefined;
    const fetchPromotions = (attempt: number) => {
      void api<{ items: EventSummary[] }>('/promotions')
        .then((r) => {
          if (!active) return;
          setPromotions(r.items);
          setPromotionsLoaded(true);
        })
        .catch((e) => {
          if (!active) return;
          const retryable =
            !(e instanceof RequestError) || e.retryable || e.code === 'DEPENDENCY_UNAVAILABLE';
          if (retryable && attempt < 15) {
            promoRetry = setTimeout(() => fetchPromotions(attempt + 1), 3500);
            return;
          }
          setPromotionsLoaded(true);
        });
    };
    fetchPromotions(0);
    void Promise.all([
      restoreUser(),
      api<{ demo_mode?: boolean }>('/auth/csrf')
        .then((meta) => {
          if (active && typeof meta.demo_mode === 'boolean') setDemoMode(meta.demo_mode);
        })
        .catch(() => undefined),
    ]).catch(() => undefined);
    setUncertain(!!pending());
    return () => {
      active = false;
      if (promoRetry) clearTimeout(promoRetry);
    };
  }, [restoreUser]);

  useEffect(() => {
    if (!hold) return;
    announcedMilestones.current = new Set();
    setCountdownAnnouncement('');
    setTick(Date.now());
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hold?.hold_id]);

  useEffect(() => {
    if (!user) return;
    const holdId = new URLSearchParams(window.location.search).get('hold');
    if (holdId && UUID_PATTERN.test(holdId)) {
      void api<HoldView>(`/holds/${encodeURIComponent(holdId)}`)
        .then(async (h) => {
          setHold(h);
          sync(h);
          const stored = loadHoldContext(h.hold_id) ?? {};
          if (h.selection.mode === 'SEATED' && !stored.seatLabels?.length) {
            try {
              const perfMap = await api<MapView>(`/performances/${h.performance_id}/map`);
              const seatIds = new Set(h.selection.seat_ids);
              stored.seatLabels = perfMap.seats
                .filter((s) => seatIds.has(s.id))
                .map((s) => `${s.row_label}${s.seat_label}`);
            } catch {
              /* Map lookup is best-effort for seat label enrichment. */
            }
          }
          setHoldContext(stored);
          setDialog('checkout');
        })
        .catch((e) => setError(e.message));
    }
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

  function acceptHold(h: HoldView, explicitContext?: HoldContext) {
    setHold(h);
    sync(h);
    const seatLabels =
      explicitContext?.seatLabels ??
      (h.selection.mode === 'SEATED' && map
        ? map.seats
            .filter((s) => h.selection.mode === 'SEATED' && h.selection.seat_ids.includes(s.id))
            .map((s) => `${s.row_label}${s.seat_label}`)
        : undefined);
    const ctx: HoldContext = {
      eventId: explicitContext?.eventId ?? selectedEvent?.id,
      eventTitle: explicitContext?.eventTitle ?? selectedEvent?.title,
      venueName: explicitContext?.venueName ?? performance?.venue_snapshot.name,
      venueCity: explicitContext?.venueCity ?? performance?.venue_snapshot.city,
      startsAt: explicitContext?.startsAt ?? performance?.starts_at,
      timezone: explicitContext?.timezone ?? performance?.venue_snapshot.timezone,
      seatLabels,
    };
    setHoldContext(ctx);
    saveHoldContext(h.hold_id, ctx);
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

  const loadBookings = useCallback(async (more = false, cursor?: string | null) => {
    const result = await api<{ items: Booking[]; next_cursor: string | null }>(
      `/bookings${more && cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    setBookings((old) => (more ? [...old, ...result.items] : result.items));
    setBookingCursor(result.next_cursor);
  }, []);

  useEffect(() => {
    if (tab !== 'bookings' || user?.role !== 'BUYER') return;
    let active = true;
    void api<{ items: Booking[]; next_cursor: string | null }>('/bookings')
      .then((result) => {
        if (!active) return;
        setBookings(result.items);
        setBookingCursor(result.next_cursor);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Unable to load bookings.');
      });
    return () => {
      active = false;
    };
  }, [tab, user?.id, user?.role]);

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
      setHoldContext(null);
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

  useEffect(() => {
    if (!hold || hold.effective_state !== 'ACTIVE') return;
    if (remaining <= 120 && remaining > 30 && !announcedMilestones.current.has(120)) {
      announcedMilestones.current.add(120);
      setCountdownAnnouncement('2 minutes remaining on your ticket hold.');
    } else if (remaining <= 30 && remaining > 0 && !announcedMilestones.current.has(30)) {
      announcedMilestones.current.add(30);
      setCountdownAnnouncement('30 seconds remaining on your ticket hold.');
    } else if (remaining === 0 && !announcedMilestones.current.has(0)) {
      announcedMilestones.current.add(0);
      setCountdownAnnouncement('Your ticket hold has expired.');
    }
  }, [hold?.hold_id, hold?.effective_state, remaining]);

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
        <div role="alert" className="alert">
          <span>
            Your last booking request didn&apos;t finish confirming. Retry to check its outcome
            safely without double-booking, or dismiss to start over.
          </span>
          <button disabled={busy} onClick={() => void task(resume)}>
            Retry pending request
          </button>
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
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className={`header ${user ? 'has-user-nav' : ''}`}>
        <a
          href="/"
          className="brand"
          onClick={(e) => {
            if (tab !== 'discover') {
              e.preventDefault();
              navigateTab('discover');
            }
          }}
        >
          <span className="brand-mark" aria-hidden="true">
            t
          </span>
          ticketflow
        </a>
        {user && (
          <button
            type="button"
            className="mobile-menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <IconMenu />
            Menu
          </button>
        )}
        <nav id="main-nav" aria-label="Main navigation" className={menuOpen ? 'nav-open' : ''}>
          <button
            className={`nav ${tab === 'discover' ? 'active' : ''}`}
            aria-current={tab === 'discover' ? 'page' : undefined}
            onClick={() => {
              navigateTab('discover');
              void task(loadPromotions);
            }}
          >
            Discover
          </button>
          {user ? (
            <>
              {user.role === 'BUYER' && (
                <button
                  className={`nav ${tab === 'bookings' ? 'active' : ''}`}
                  aria-current={tab === 'bookings' ? 'page' : undefined}
                  onClick={() => navigateTab('bookings')}
                >
                  My bookings
                </button>
              )}
              <button
                className={`nav ${tab === 'profile' ? 'active' : ''}`}
                aria-current={tab === 'profile' ? 'page' : undefined}
                onClick={() => navigateTab('profile')}
              >
                Profile
              </button>
              {user.role === 'BUYER' && (
                <button
                  className={`nav ${tab === 'concierge' ? 'active' : ''}`}
                  aria-current={tab === 'concierge' ? 'page' : undefined}
                  onClick={() => navigateTab('concierge')}
                >
                  Find tickets
                </button>
              )}
              <button
                className={`nav ${tab === 'policies' ? 'active' : ''}`}
                aria-current={tab === 'policies' ? 'page' : undefined}
                onClick={() => navigateTab('policies')}
              >
                Policy help
              </button>
              {user.role === 'ADMIN' && (
                <button
                  className={`nav ${tab === 'admin' ? 'active' : ''}`}
                  aria-current={tab === 'admin' ? 'page' : undefined}
                  onClick={() => navigateTab('admin')}
                >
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
                    setHoldContext(null);
                    navigateTab('discover', false);
                    setDialog(null);
                    window.history.replaceState(null, '', '/');
                  })
                }
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <button
                className={`nav ${tab === 'policies' ? 'active' : ''}`}
                aria-current={tab === 'policies' ? 'page' : undefined}
                onClick={() => navigateTab('policies')}
              >
                Policy help
              </button>
              <button
                className="primary compact"
                onClick={() => {
                  setError('');
                  setDialog('login');
                }}
              >
                Sign in
              </button>
            </>
          )}
        </nav>
      </header>
      <main id="main-content">
        {tab === 'concierge' && user?.role === 'BUYER' && (
          <ConciergePanel
            key={user.id}
            busy={busy}
            onOpenEvent={(eventId, performanceId) =>
              void task(() => openEventById(eventId, performanceId))
            }
            onReserve={(proposal, option, returnFocus) =>
              void task(
                async (proof) => {
                  acceptHold(
                    await domain<HoldView>('/concierge/holds', { proposal, approved: true }, proof),
                    {
                      eventId: option.event_id,
                      eventTitle: option.event_title,
                      venueName: option.venue,
                      venueCity: option.city,
                      startsAt: option.starts_at,
                      timezone: option.timezone,
                      seatLabels: option.seats.map((s) => `${s.row_label}${s.seat_label}`),
                    },
                  );
                },
                undefined,
                returnFocus,
              )
            }
          />
        )}
        {tab === 'policies' && (
          <PolicyAssistant
            key={user?.id ?? 'guest'}
            canAsk={user?.role === 'BUYER'}
            onRequestSignIn={() => {
              setError('');
              setDialog('login');
            }}
          />
        )}
        {!dialog && !verification && messages}
        {hold && ['ACTIVE', 'CHECKOUT_PENDING'].includes(hold.effective_state) && (
          <div className="reservation-bar">
            <span>
              Your reservation · {plural(hold.selection.quantity, 'ticket')} ·{' '}
              {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')} left
            </span>
            <button
              onClick={() => {
                setError('');
                setDialog('checkout');
              }}
            >
              Continue reservation
            </button>
          </div>
        )}
        {tab === 'discover' && (
          <>
            {!promotionsLoaded ? (
              <section
                aria-label="Loading featured events"
                aria-busy="true"
                className="hero-featured"
              >
                <div className="spotlight spotlight-skeleton" aria-hidden="true">
                  <div className="spotlight-copy">
                    <div className="spotlight-copy-body" style={{ width: '100%' }}>
                      <div className="skeleton-line skeleton-short" style={{ width: '32%' }} />
                      <div
                        className="skeleton-line skeleton-title"
                        style={{ height: 34, width: '78%' }}
                      />
                      <div className="skeleton-line" style={{ width: '92%' }} />
                      <div className="skeleton-line" style={{ width: '68%' }} />
                    </div>
                    <div className="skeleton-line" style={{ height: 42, width: 132 }} />
                  </div>
                  <div className="skeleton-media skeleton-hero-media" />
                </div>
              </section>
            ) : promotions.length ? (
              (() => {
                const activeIndex = spotlightIndex % promotions.length;
                const featured = promotions[activeIndex];
                // Show at most 4 visible spotlight tabs to stay within working-memory limits.
                const maxRail = 4;
                const windowStart =
                  promotions.length <= maxRail
                    ? 0
                    : Math.min(Math.max(0, activeIndex - 1), promotions.length - maxRail);
                const visiblePromotions = promotions
                  .slice(windowStart, windowStart + maxRail)
                  .map((item, offsetIdx) => ({ item, idx: windowStart + offsetIdx }));

                return (
                  <section aria-label="Featured events" className="hero-featured">
                    <article
                      id="hero-spotlight-panel"
                      role={promotions.length > 1 ? 'tabpanel' : undefined}
                      aria-labelledby={
                        promotions.length > 1 ? `hero-tab-${activeIndex}` : undefined
                      }
                      className="spotlight"
                    >
                      <div className="spotlight-copy">
                        <div className="spotlight-copy-body">
                          <div className="spotlight-meta-row">
                            <span className="feature-badge">
                              {featured.sponsor_name
                                ? `Sponsored · ${featured.sponsor_name}`
                                : 'Featured'}
                            </span>
                            <span className="badge">{categoryLabels[featured.category]}</span>
                          </div>
                          <h1>{featured.title}</h1>
                          <p>{featured.description}</p>
                          {(featured.next_starts_at ||
                            featured.city ||
                            featured.from_price_minor != null) && (
                            <div className="spotlight-facts">
                              {featured.next_starts_at && (
                                <span>{showTime(featured.next_starts_at)}</span>
                              )}
                              {featured.city && <span>{featured.city}</span>}
                              {featured.from_price_minor != null && (
                                <strong>From {rupees(featured.from_price_minor)}</strong>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="spotlight-actions">
                          <button
                            className="primary"
                            disabled={busy}
                            aria-label={`Get tickets for ${featured.title}`}
                            onClick={() => void task(() => chooseEvent(featured))}
                          >
                            Get tickets
                          </button>
                          {promotions.length > 1 && (
                            <div className="hero-nav-controls">
                              <button
                                type="button"
                                className="hero-arrow"
                                aria-label="Previous featured event"
                                onClick={() =>
                                  setSpotlightIndex(
                                    (activeIndex - 1 + promotions.length) % promotions.length,
                                  )
                                }
                              >
                                <IconChevronLeft />
                              </button>
                              <span className="hero-counter">
                                {activeIndex + 1} / {promotions.length}
                              </span>
                              <button
                                type="button"
                                className="hero-arrow"
                                aria-label="Next featured event"
                                onClick={() =>
                                  setSpotlightIndex((activeIndex + 1) % promotions.length)
                                }
                              >
                                <IconChevronRight />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      <EventBill event={featured} hero />
                    </article>
                    {promotions.length > 1 && (
                      <div className="hero-rail-wrap">
                        <span className="sr-only" aria-live="polite">
                          Featured event {activeIndex + 1} of {promotions.length}: {featured.title}
                        </span>
                        <div
                          className="hero-rail"
                          role="tablist"
                          aria-label="More featured events"
                          onKeyDown={(e) => {
                            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
                              return;
                            }
                            e.preventDefault();
                            const nextIdx =
                              e.key === 'ArrowRight'
                                ? (activeIndex + 1) % promotions.length
                                : e.key === 'ArrowLeft'
                                  ? (activeIndex - 1 + promotions.length) % promotions.length
                                  : e.key === 'Home'
                                    ? 0
                                    : promotions.length - 1;
                            setSpotlightIndex(nextIdx);
                            requestAnimationFrame(() => {
                              document.getElementById(`hero-tab-${nextIdx}`)?.focus();
                            });
                          }}
                        >
                          {visiblePromotions.map(({ item, idx }) => (
                            <button
                              key={item.id}
                              id={`hero-tab-${idx}`}
                              type="button"
                              role="tab"
                              aria-selected={idx === activeIndex}
                              aria-controls="hero-spotlight-panel"
                              tabIndex={idx === activeIndex ? 0 : -1}
                              className={`hero-rail-item ${idx === activeIndex ? 'active' : ''}`}
                              onClick={() => setSpotlightIndex(idx)}
                            >
                              <span
                                className={`hero-rail-tag ${item.sponsor_name ? 'is-sponsored' : ''}`}
                              >
                                {item.sponsor_name ? 'Sponsored' : categoryLabels[item.category]}
                              </span>
                              <span className="hero-rail-title">{item.title}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                );
              })()
            ) : (
              <section className="discovery-hero">
                <div>
                  <h1>
                    Live shows, direct
                    <br />
                    <em>from the box office.</em>
                  </h1>
                  <p>
                    Movies, concerts, and stand-up across India. Reserve numbered seats or open
                    floor tickets in INR with no added fees.
                  </p>
                  <a className="primary" href="#discover-events">
                    Browse shows
                  </a>
                </div>
                <div className="hero-stub" aria-hidden="true">
                  <div className="hero-stub-top">
                    <span>TICKETFLOW BOX OFFICE</span>
                    <span>ADMIT ONE</span>
                  </div>
                  <div className="hero-stub-title">
                    Pick your seat.
                    <br />
                    Hold for 10 min.
                  </div>
                  <div className="hero-stub-meta">
                    <div>
                      Formats
                      <strong>Movies &amp; Live</strong>
                    </div>
                    <div>
                      Seating
                      <strong>Arc Map &amp; Floor</strong>
                    </div>
                    <div>
                      Pricing
                      <strong>INR · Direct</strong>
                    </div>
                  </div>
                </div>
              </section>
            )}
            <section id="discover-events" className="discovery-section">
              <div className="section-head">
                <h2>Browse shows</h2>
                <label className="search-label">
                  <span className="sr-only">Search events</span>
                  <input
                    type="search"
                    maxLength={100}
                    placeholder="Search shows or cities…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>
              <div className="category-tabs" role="group" aria-label="Event categories">
                {[['', 'All shows'], ...Object.entries(categoryLabels)].map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={category === value}
                    className={category === value ? 'active' : ''}
                    onClick={() => setCategory(value)}
                  >
                    {label}
                  </button>
                ))}
                {(category || search.trim()) && (
                  <button
                    type="button"
                    className="filter-clear"
                    onClick={() => {
                      setCategory('');
                      setSearch('');
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              {catalogError && (
                <div role="alert" className="alert">
                  <span>{catalogError}</span>
                  <button type="button" onClick={() => setCatalogNonce((n) => n + 1)}>
                    Try again
                  </button>
                </div>
              )}
              {catalogLoading ? (
                <>
                  <p role="status" className="small muted catalog-status">
                    Loading shows…
                    {catalogSlow
                      ? ' Waking up the demo server — first load may take up to a minute.'
                      : ''}
                  </p>
                  <div className="cards event-grid" aria-busy="true" aria-label="Loading shows">
                    {Array.from({ length: 6 }, (_, i) => (
                      <div key={i} className="event-card event-card-skeleton" aria-hidden="true">
                        <div className="skeleton-media" />
                        <div className="event-info">
                          <div className="skeleton-line skeleton-title" />
                          <div className="skeleton-line" />
                          <div className="skeleton-line skeleton-short" />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="cards event-grid">
                    {events.map((event) => {
                      const promoBadge = event.sponsor_name
                        ? 'Sponsored'
                        : event.promoted
                          ? 'Featured'
                          : null;
                      return (
                        <article key={event.id} className="event-card">
                          <EventBill event={event} badge={promoBadge} />
                          <div className="event-info">
                            <span className="sr-only">
                              {categoryLabels[event.category]}
                              {promoBadge ? ` · ${promoBadge}` : ''}
                            </span>
                            <h3>
                              <button
                                type="button"
                                className="event-card-trigger"
                                disabled={busy}
                                onClick={() => void task(() => chooseEvent(event))}
                              >
                                {event.title}
                              </button>
                            </h3>
                            <p className="event-description">{event.description}</p>
                            <div className="event-card-foot">
                              <p className="event-schedule">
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
                                <span className="text-link" aria-hidden="true">
                                  Get tickets
                                </span>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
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
                        Show all shows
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
                      More shows
                    </button>
                  )}
                </>
              )}
            </section>
          </>
        )}
        {tab === 'profile' && user && (
          <section className="panel narrow">
            <h1>Contact profile</h1>
            <p className="muted">New bookings save an immutable copy of your contact details.</p>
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
              <div className="dialog-actions">
                <button className="primary" disabled={busy}>
                  Save details
                </button>
                <button type="button" onClick={() => void task(restoreUser)}>
                  Reload current profile
                </button>
              </div>
            </form>
          </section>
        )}
        {tab === 'bookings' && user?.role === 'BUYER' && (
          <section>
            <h1>My bookings</h1>
            {!bookings.length && (
              <div className="empty-state">
                <h2>No bookings yet.</h2>
                <p className="muted">Confirmed and pending ticket reservations appear here.</p>
                <button onClick={() => navigateTab('discover')}>Browse shows</button>
              </div>
            )}
            <div className="cards">
              {bookings.map((b) => (
                <a className="panel booking-card" key={b.id} href={`/bookings/${b.id}`}>
                  <span className={`badge status-${b.status.toLowerCase()}`}>
                    {statusLabel(b.status)}
                  </span>
                  <h2>{b.booking_reference}</h2>
                  <p>
                    {plural(b.quantity, 'ticket')} · {rupees(b.total_minor)}
                  </p>
                  <span className="booking-card-link">View booking</span>
                </a>
              ))}
            </div>
            {bookingCursor && (
              <button
                className="load-more"
                disabled={busy}
                onClick={() => void task(() => loadBookings(true, bookingCursor))}
              >
                Load more bookings
              </button>
            )}
          </section>
        )}
        {tab === 'admin' && user?.role === 'ADMIN' && <Admin />}
      </main>
      <footer>
        <span className="brand">ticketflow</span>
        <span>Simulated payments · INR · 10-min seat holds · Up to 6 tickets per show</span>
      </footer>
      {verification && (
        <Dialog
          title="Verify this request"
          onClose={cancelVerification}
          returnFocus={verification.returnFocus}
          descriptionId="verification-instructions"
        >
          {verification.widget ? (
            <>
              <p id="verification-instructions">
                Complete Cloudflare verification to continue. Active hold timers continue running
                during verification.
              </p>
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
            </>
          ) : (
            <p id="verification-instructions">
              Complete verification to continue with your ticket request.
            </p>
          )}
          {error && (
            <div role="alert" className="alert">
              {error}
            </div>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="primary"
              disabled={busy || Boolean(verification.widget && !providerToken)}
              onClick={() => void confirmVerification()}
            >
              {verification.widget ? 'Continue' : 'Complete verification'}
            </button>
            {verification.widget && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void task(verification.work, undefined, verification.returnFocus)}
              >
                Start verification again
              </button>
            )}
            <button type="button" disabled={busy} onClick={cancelVerification}>
              Cancel
            </button>
          </div>
        </Dialog>
      )}
      {dialog === 'login' && !verification && (
        <Dialog title="Sign in to TicketFlow" allowBackdropClose onClose={closeDialog}>
          {messages}
          <p className="muted">Sign in to reserve tickets and manage your bookings.</p>
          {demoMode ? (
            <div className="demo-callout">
              <p className="small muted">
                Exploring the portfolio demo? Sign in immediately as the demo buyer account.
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
                Continue as Demo Buyer
              </button>
            </div>
          ) : (
            <p className="small muted">
              Local environment: use a seeded buyer or admin account configured in your local
              <code>.env</code>.
            </p>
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
                placeholder="you@example.com"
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
              Sign in
            </button>
          </form>
        </Dialog>
      )}
      {dialog === 'seats' && !verification && (
        <Dialog
          title="Choose your spot"
          wide
          allowBackdropClose
          onClose={closeDialog}
          returnFocus={eventTrigger.current}
        >
          {messages}
          {!map || !performance ? (
            <p role="status">
              {busy ? 'Loading performances and seating…' : 'No performances available.'}
            </p>
          ) : (
            <>
              <div className="event-dialog-bar">
                <div className="event-dialog-title-group">
                  <h3>{selectedEvent?.title}</h3>
                  <p>
                    {selectedEvent && `${categoryLabels[selectedEvent.category]} · `}
                    {performance.venue_snapshot.name} · {performance.venue_snapshot.city}
                  </p>
                </div>
                <div className="event-dialog-controls">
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
                  <span className="step-chip">Step 1 of 2 · Select tickets</span>
                </div>
              </div>
              <div className="booking-workspace">
                <div className="map-panel">
                  <div className="pool-legend" role="group" aria-label="Ticket tiers">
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
                        <span
                          style={{ background: tierColor(p.color_hex, p.tier_label) }}
                          className="swatch"
                        />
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
                    onSeat={(id, seatPoolId) => {
                      if (busy) return;
                      if (seatPoolId !== poolId) {
                        const targetPool = map.pools.find((p) => p.id === seatPoolId);
                        setPoolId(seatPoolId);
                        setSeats([id]);
                        setQuantity(1);
                        setError('');
                        if (seats.length && targetPool) {
                          setNotice(
                            `Switched to ${targetPool.tier_label} (${targetPool.section_label}). One tier per reservation.`,
                          );
                        }
                        return;
                      }
                      if (seats.includes(id)) {
                        setError('');
                        setSeats((old) => old.filter((s) => s !== id));
                      } else if (seats.length < 6) {
                        setError('');
                        setSeats((old) => [...old, id]);
                      } else setError('Choose at most six seats.');
                    }}
                  />
                  <div className="state-legend" aria-label="Seat status legend">
                    <span className="legend-item">
                      <span className="legend-swatch" aria-hidden="true" />
                      Available
                    </span>
                    <span className="legend-item">
                      <span className="legend-swatch is-selected" aria-hidden="true" />
                      Selected
                    </span>
                    <span className="legend-item">
                      <span className="legend-swatch is-unavailable" aria-hidden="true" />
                      Held / booked
                    </span>
                  </div>
                  <p className="small muted">
                    Choose one tier per reservation. Clicking a seat in another tier switches tiers
                    automatically.
                  </p>
                </div>
                <aside className="panel order">
                  <h3>{pool?.tier_label || 'Choose a tier'}</h3>
                  <p className="muted">{pool?.section_label}</p>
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
                          {plural(
                            pool.allocation_mode === 'SEATED' ? seats.length : quantity,
                            'ticket',
                          )}
                        </span>
                        <strong>
                          {rupees(
                            pool.unit_price_minor *
                              (pool.allocation_mode === 'SEATED' ? seats.length : quantity),
                          )}
                        </strong>
                      </div>
                      <p className="small muted">
                        No added fees. Holds last 10 minutes and cannot be extended. Up to 6 tickets
                        per show.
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
                        {user ? 'Reserve tickets' : 'Sign in to reserve'}
                      </button>
                      {user?.role === 'ADMIN' && (
                        <p className="small muted">Use a buyer account to book tickets.</p>
                      )}
                      <button
                        type="button"
                        className="order-policy-link"
                        onClick={() => {
                          closeDialog();
                          navigateTab('policies');
                        }}
                      >
                        Hold &amp; booking policy
                      </button>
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
          <span className="step-chip">Step 2 of 2 · Contact &amp; checkout</span>
          <div className="checkout-summary">
            <h3>
              {holdContext?.eventTitle ||
                `${hold.section_label} · ${plural(hold.selection.quantity, 'ticket')}`}
            </h3>
            {(holdContext?.venueName || holdContext?.startsAt) && (
              <p className="checkout-event-meta">
                {holdContext.venueName}
                {holdContext.venueCity ? `, ${holdContext.venueCity}` : ''}
                {holdContext.startsAt
                  ? ` · ${showTime(holdContext.startsAt, holdContext.timezone)}`
                  : ''}
              </p>
            )}
            <p>
              {hold.tier_label} · {hold.section_label} · {plural(hold.selection.quantity, 'ticket')}{' '}
              · {statusLabel(hold.effective_state)}
            </p>
            {holdContext?.seatLabels && holdContext.seatLabels.length > 0 && (
              <div className="checkout-seats" aria-label="Selected seats">
                {holdContext.seatLabels.map((label) => (
                  <span key={label} className="seat-chip">
                    {label}
                  </span>
                ))}
              </div>
            )}
            <strong>{rupees(hold.total_minor)}</strong>
            {hold.effective_state === 'ACTIVE' && (
              <p
                className={`countdown ${remaining <= 120 ? 'countdown-urgent' : ''}`}
                aria-label="Time remaining"
              >
                {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')} remaining
              </p>
            )}
            <span className="sr-only" aria-live="polite">
              {countdownAnnouncement}
            </span>
          </div>
          {hold.booking_id ? (
            <a className="primary" href={`/bookings/${hold.booking_id}`}>
              View booking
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
                Confirm contact &amp; simulate payment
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
              <div className="dialog-actions" style={{ justifyContent: 'center' }}>
                {holdContext?.eventId && (
                  <button
                    className="primary"
                    type="button"
                    onClick={() => {
                      const eid = holdContext.eventId!;
                      setHold(null);
                      window.history.replaceState(null, '', '/');
                      void task(() => openEventById(eid, hold.performance_id));
                    }}
                  >
                    Choose seats again
                  </button>
                )}
                <button type="button" onClick={closeDialog}>
                  Back to shows
                </button>
              </div>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
