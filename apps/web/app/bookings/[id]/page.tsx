'use client';
import { useEffect, useState, use } from 'react';
import { UUID_PATTERN, type BookingView } from '../../../../../packages/contracts/src';
import { api, RequestError, rupees, showTime } from '../../api';
import { IconCheck, IconChevronLeft, IconClock, IconMinus, plural, statusLabel } from '../../ui';

export default function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [envLabel, setEnvLabel] = useState('DEMO');

  useEffect(() => {
    void api<{ environment_label?: string }>('/auth/csrf')
      .then((meta) => {
        if (meta.environment_label) setEnvLabel(meta.environment_label);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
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

  const b = booking;
  const snapshot = b?.performance_snapshot;
  const venue = snapshot?.venue as { name?: string; city?: string; timezone?: string } | undefined;
  const confirmed = b?.booking_status === 'CONFIRMED';

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="header">
        <a className="brand" href="/">
          <span className="brand-mark" aria-hidden="true">
            t
          </span>
          ticketflow
          <span className="demo">{envLabel}</span>
        </a>
        <nav aria-label="Booking navigation">
          <a className="nav-back" href="/">
            <IconChevronLeft />
            Back to shows
          </a>
        </nav>
      </header>
      <main id="main-content">
        {error && (
          <div role="alert" className="alert">
            <span>{error}</span>
            <button onClick={() => setRetry((v) => v + 1)}>Refresh status</button>
            <a className="inline-link" href="/">
              Sign in
            </a>
          </div>
        )}
        {!b && !error && <p role="status">Retrieving your booking…</p>}
        {b && (
          <section className="booking-detail panel">
            <div className="booking-detail-head">
              <div className={`status-symbol ${confirmed ? 'good' : ''}`} aria-hidden="true">
                {confirmed ? <IconCheck /> : b.resolution_pending ? <IconClock /> : <IconMinus />}
              </div>
              <div>
                <span className={`badge status-${b.effective_booking_status.toLowerCase()}`}>
                  {statusLabel(b.effective_booking_status)}
                </span>
                <h1>
                  {confirmed
                    ? 'Booking confirmed.'
                    : b.effective_booking_status === 'EXPIRED'
                      ? 'This reservation has expired.'
                      : b.booking_status === 'FAILED'
                        ? 'The simulated payment failed.'
                        : 'Your checkout is in progress.'}
                </h1>
                <p>
                  {b.resolution_pending
                    ? b.effective_booking_status === 'EXPIRED'
                      ? 'Booking expired; payment resolution is pending.'
                      : 'Waiting for simulated settlement and recovery. This page updates automatically.'
                    : confirmed
                      ? 'Your tickets are saved. You can return to this page at any time.'
                      : b.compensation_status === 'COMPLETED'
                        ? 'Simulated compensation completed. Inventory was not reclaimed.'
                        : 'Select tickets again to start a new reservation.'}
                </p>
              </div>
            </div>
            <div className="ticket">
              <div>
                <p className="small muted">{String(snapshot?.event_title || 'Booked show')}</p>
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
                        : `${plural(i.quantity, 'standing ticket')}`}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="ticket-total">
                <p className="small muted">Total · No added fees</p>
                <h2>{rupees(b.total_minor)}</h2>
                <p>{plural(b.quantity, 'ticket')}</p>
              </div>
            </div>
            <dl className="status-grid">
              <div>
                <dt>Booking</dt>
                <dd>{statusLabel(b.booking_status)}</dd>
              </div>
              <div>
                <dt>Simulated payment</dt>
                <dd>{statusLabel(b.payment_status)}</dd>
              </div>
              <div>
                <dt>Simulated compensation</dt>
                <dd>{statusLabel(b.compensation_status)}</dd>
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
            <div className="booking-actions">
              <button onClick={() => setRetry((v) => v + 1)}>Refresh status</button>
              <a className="primary" href="/">
                Browse more shows
              </a>
            </div>
          </section>
        )}
      </main>
    </>
  );
}
