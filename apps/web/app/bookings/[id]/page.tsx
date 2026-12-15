'use client';
import { useEffect, useState, use } from 'react';
import { UUID_PATTERN, type BookingView } from '../../../../../packages/contracts/src';
import { api, RequestError, rupees, showTime } from '../../api';
export default function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [booking, setBooking] = useState<BookingView | null>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0),
    [envLabel, setEnvLabel] = useState('DEMO');
  useEffect(() => {
    void api<{ environment_label?: string }>('/auth/csrf')
      .then((meta) => {
        if (meta.environment_label) setEnvLabel(meta.environment_label);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    let cancelled = false,
      timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    async function poll() {
      if (!UUID_PATTERN.test(id)) {
        setError('Booking identifier is invalid.');
        return;
      }
      try {
        const b = await api<BookingView>(`/bookings/${encodeURIComponent(id)}`);
        if (cancelled) return;
        setBooking(b);
        setError('');
        failures = 0;
        if (b.resolution_pending || b.booking_status === 'PENDING') timer = setTimeout(poll, 2000);
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'Status unavailable.');
        if (e instanceof RequestError && !e.retryable) return;
        failures++;
        if (failures < 6) timer = setTimeout(poll, Math.min(30000, 2000 * 2 ** failures));
      }
    }
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, retry]);
  const b = booking,
    snapshot = b?.performance_snapshot,
    venue = snapshot?.venue as { name?: string; city?: string; timezone?: string } | undefined;
  const confirmed = b?.booking_status === 'CONFIRMED';
  return (
    <>
      <header className="header">
        <a className="brand" href="/">
          <span className="brand-mark">t</span>ticketflow<span className="demo">{envLabel}</span>
        </a>
        <a href="/">← Back to discover</a>
      </header>
      <main>
        <p className="eyebrow">YOUR BOOKING</p>
        {error && (
          <div role="alert" className="alert">
            {error}
            <button onClick={() => setRetry((v) => v + 1)}>Refresh status</button>
            <a href="/">Sign in</a>
          </div>
        )}
        {!b && !error && <p role="status">Retrieving your booking…</p>}
        {b && (
          <section className="booking-detail panel">
            <div className={`status-symbol ${confirmed ? 'good' : ''}`} aria-hidden="true">
              {confirmed ? '✓' : b.resolution_pending ? '◷' : '—'}
            </div>
            <span className="badge">{b.effective_booking_status}</span>
            <h1>
              {confirmed
                ? 'You have a place.'
                : b.effective_booking_status === 'EXPIRED'
                  ? 'This reservation has expired.'
                  : b.booking_status === 'FAILED'
                    ? 'The simulated payment failed.'
                    : 'Your checkout is in progress.'}
            </h1>
            <p>
              {b.resolution_pending
                ? b.effective_booking_status === 'EXPIRED'
                  ? 'Booking expired; payment resolution pending.'
                  : 'Waiting for the simulator and recovery worker. This page updates automatically.'
                : confirmed
                  ? 'Your booking is persisted. You can return to this page at any time.'
                  : b.compensation_status === 'COMPLETED'
                    ? 'Simulated compensation completed. Inventory was not reclaimed.'
                    : 'Select tickets again to start a new reservation.'}
            </p>
            <div className="ticket">
              <div>
                <p className="eyebrow">{String(snapshot?.event_title || 'Your experience')}</p>
                <h2>{b.booking_reference}</h2>
                <p>
                  {venue?.name} · {venue?.city}
                </p>
                {typeof snapshot?.starts_at === 'string' && (
                  <p>{showTime(String(snapshot.starts_at), venue?.timezone)}</p>
                )}
                <ul className="ticket-items">
                  {b.items.map((i) => (
                    <li key={i.id}>
                      {i.tier_label} · {i.section_label} ·{' '}
                      {i.row_label
                        ? `Row ${i.row_label}, seat ${i.seat_label}`
                        : `${i.quantity} standing ticket(s)`}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="eyebrow">TOTAL · NO ADDED FEES</p>
                <h2>{rupees(b.total_minor)}</h2>
                <p>{b.quantity} ticket(s)</p>
              </div>
            </div>
            <dl className="status-grid">
              <div>
                <dt>Booking</dt>
                <dd>{b.booking_status}</dd>
              </div>
              <div>
                <dt>Simulated payment</dt>
                <dd>{b.payment_status}</dd>
              </div>
              <div>
                <dt>Simulated compensation</dt>
                <dd>{b.compensation_status || 'Not required'}</dd>
              </div>
              <div>
                <dt>Reservation deadline</dt>
                <dd>{showTime(b.expires_at, venue?.timezone)}</dd>
              </div>
            </dl>
            <div className="contact-review">
              <strong>Booking contact snapshot</strong>
              <p>
                {b.contact_name}
                <br />
                {b.contact_email}
                <br />
                {b.contact_phone_e164 || 'No phone supplied'}
              </p>
            </div>
            <p className="small muted">
              Payment and compensation are simulations. The booking reference is a lookup reference;
              no admission or QR scanning is included.
            </p>
            <button onClick={() => setRetry((v) => v + 1)}>Refresh status</button>
            <a className="primary" href="/">
              Explore more experiences ↗
            </a>
          </section>
        )}
      </main>
    </>
  );
}
