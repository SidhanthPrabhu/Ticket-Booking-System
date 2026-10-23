'use client';
import { useEffect, useState } from 'react';
import { api, showTime, paise } from './api';
import type { Configuration } from '../../../packages/contracts/src';
type Draft = Configuration & { id: string; status: string; configuration_version: number };
export default function Admin() {
  const [events, setEvents] = useState<{ id: string; title: string }[]>([]),
    [venues, setVenues] = useState<{ id: string; name: string }[]>([]),
    [eventId, setEventId] = useState(''),
    [drafts, setDrafts] = useState<Draft[]>([]),
    [dirtyDrafts, setDirtyDrafts] = useState<string[]>([]);
  const [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [venueId, setVenueId] = useState(''),
    [starts, setStarts] = useState(''),
    [capacity, setCapacity] = useState(40),
    [vipPrice, setVipPrice] = useState('1500'),
    [standingPrice, setStandingPrice] = useState('750'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [operations, setOperations] = useState<Record<
      string,
      { count: number; oldest_age_seconds: number | null }
    > | null>(null);
  const task = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
      setNotice(
        'If a create response was lost, reload the event and performance lists before resubmitting.',
      );
    } finally {
      setBusy(false);
    }
  };
  const load = async () => {
    const [ev, v, ops] = await Promise.all([
      api<{ items: typeof events; next_cursor: string | null }>('/admin/events?limit=100'),
      api<{ items: typeof venues; next_cursor: string | null }>('/admin/venues?limit=100'),
      api<Record<string, { count: number; oldest_age_seconds: number | null }>>(
        '/admin/operations',
      ),
    ]);
    setEvents(ev.items);
    setVenues(v.items);
    setVenueId((old) => old || v.items[0]?.id || '');
    const { request_id, ...counts } = ops;
    setOperations(counts);
  };
  const loadDrafts = async (eid: string) => {
    const result = await api<{ items: Draft[] }>(`/admin/events/${eid}/performances`);
    setDrafts(result.items);
    setDirtyDrafts([]);
  };
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  async function createDraft() {
    const vip = crypto.randomUUID(),
      standing = crypto.randomUUID(),
      begin = new Date(starts),
      open = new Date(),
      close = new Date(begin.getTime() - 60000);
    const cfg: Configuration = {
      venue_id: venueId,
      label: 'Evening show',
      starts_at: begin.toISOString(),
      ends_at: new Date(begin.getTime() + 7200000).toISOString(),
      sales_open_at: open.toISOString(),
      sales_close_at: close.toISOString(),
      map_width: 800,
      map_height: 540,
      stage_label: 'STAGE',
      stage_geometry: { x: 220, y: 20, width: 360, height: 65 },
      tiers: [
        { id: vip, label: 'VIP', color_hex: '#8e58ba' },
        { id: standing, label: 'Standing', color_hex: '#26867b' },
      ],
      sections: [
        {
          id: crypto.randomUUID(),
          pool_id: crypto.randomUUID(),
          tier_id: vip,
          label: 'Front rows',
          allocation_mode: 'SEATED',
          geometry: { x: 100, y: 120, width: 600, height: 230 },
          unit_price_minor: paise(vipPrice),
          currency: 'INR',
          capacity: 24,
          seats: Array.from({ length: 24 }, (_, i) => ({
            id: crypto.randomUUID(),
            row_label: ['A', 'B', 'C'][Math.floor(i / 8)],
            seat_label: String((i % 8) + 1),
            x: 150 + (i % 8) * 70,
            y: 160 + Math.floor(i / 8) * 70,
          })),
        },
        {
          id: crypto.randomUUID(),
          pool_id: crypto.randomUUID(),
          tier_id: standing,
          label: 'Open floor',
          allocation_mode: 'STANDING',
          geometry: { x: 100, y: 390, width: 600, height: 100 },
          unit_price_minor: paise(standingPrice),
          currency: 'INR',
          capacity,
          seats: [],
        },
      ],
    };
    await api(`/admin/events/${eventId}/performances`, {
      method: 'POST',
      body: JSON.stringify(cfg),
    });
    await loadDrafts(eventId);
    setNotice('Draft created. Review it before publishing.');
  }
  return (
    <section>
      <p className="eyebrow">EVENT DESK</p>
      <h1>Bring the next moment to life.</h1>
      {error && (
        <div role="alert" className="alert">
          {error}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="admin-grid">
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            void task(async () => {
              const result = await api<{ id: string }>('/admin/events', {
                method: 'POST',
                body: JSON.stringify({ title, description }),
              });
              await load();
              setEventId(result.id);
              setDrafts([]);
              setTitle('');
              setDescription('');
              setNotice('Event created. Add a performance next.');
            });
          }}
        >
          <h2>Create an event</h2>
          <label>
            Title
            <input
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Description
            <textarea
              required
              maxLength={10000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy}>
            Create event
          </button>
        </form>
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            void task(createDraft);
          }}
        >
          <h2>Add a performance</h2>
          <p className="muted small">
            Seeded layout: 24 numbered VIP seats and an open standing section. All prices freeze
            when published.
          </p>
          <label>
            Event
            <select
              required
              value={eventId}
              onChange={(e) => {
                setEventId(e.target.value);
                if (e.target.value) void task(() => loadDrafts(e.target.value));
              }}
            >
              <option value="">Choose an event</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Venue
            <select required value={venueId} onChange={(e) => setVenueId(e.target.value)}>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Starts (your local time)
            <input
              type="datetime-local"
              required
              value={starts}
              onChange={(e) => setStarts(e.target.value)}
            />
          </label>
          <div className="form-row">
            <label>
              VIP price (₹)
              <input
                type="number"
                min="0"
                max="10000000"
                step="0.01"
                value={vipPrice}
                onChange={(e) => setVipPrice(e.target.value)}
              />
            </label>
            <label>
              Standing price (₹)
              <input
                type="number"
                min="0"
                max="10000000"
                step="0.01"
                value={standingPrice}
                onChange={(e) => setStandingPrice(e.target.value)}
              />
            </label>
          </div>
          <label>
            Standing capacity
            <input
              type="number"
              min="1"
              max="1000000"
              required
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
            />
          </label>
          <button className="primary" disabled={busy || !eventId}>
            Create draft performance
          </button>
        </form>
      </div>
      <div className="section-head">
        <h2>Review performances</h2>
        <button
          disabled={busy}
          onClick={() =>
            void task(async () => {
              await load();
              if (eventId) await loadDrafts(eventId);
            })
          }
        >
          Reload lists & operations
        </button>
      </div>
      {drafts.map((d) => (
        <div key={d.id} className="panel draft">
          <div>
            <span className="badge">
              {d.status} · VERSION {d.configuration_version}
            </span>
            {d.status === 'DRAFT' ? (
              <label>
                Performance label
                <input
                  maxLength={120}
                  value={d.label || ''}
                  onChange={(e) => {
                    setDirtyDrafts((old) => [...new Set([...old, d.id])]);
                    setDrafts((old) =>
                      old.map((item) =>
                        item.id === d.id ? { ...item, label: e.target.value } : item,
                      ),
                    );
                  }}
                />
              </label>
            ) : (
              <h3>{d.label}</h3>
            )}
            <p>
              {showTime(d.starts_at)} ·{' '}
              {d.sections
                .map((s) => `${s.label}: ${s.capacity} at ₹${s.unit_price_minor / 100}`)
                .join(' / ')}
            </p>
          </div>
          {d.status === 'DRAFT' && (
            <div className="draft-actions">
              <button
                disabled={busy}
                onClick={() =>
                  void task(async () => {
                    const { id, status, configuration_version, ...cfg } = d;
                    await api(`/admin/performances/${id}/configuration`, {
                      method: 'PUT',
                      body: JSON.stringify({
                        ...cfg,
                        expected_configuration_version: configuration_version,
                      }),
                    });
                    await loadDrafts(eventId);
                    setNotice('Draft changes saved. Review before publishing.');
                  })
                }
              >
                Save draft changes
              </button>
              <button
                className="primary"
                disabled={busy || dirtyDrafts.includes(d.id)}
                onClick={() =>
                  void task(async () => {
                    await api(`/admin/performances/${d.id}/publish`, {
                      method: 'POST',
                      body: JSON.stringify({
                        expected_configuration_version: d.configuration_version,
                      }),
                    });
                    await loadDrafts(eventId);
                    setNotice('Performance published. Schedule, prices and layout are frozen.');
                  })
                }
              >
                Publish performance
              </button>
            </div>
          )}
        </div>
      ))}
      {operations && (
        <>
          <h2>Recovery backlog</h2>
          <div className="status-grid">
            {Object.entries(operations)
              .filter(([, v]) => v && typeof v === 'object')
              .map(([name, v]) => (
                <div key={name}>
                  <dt>{name.replaceAll('_', ' ')}</dt>
                  <dd>
                    {v.count} · oldest {Math.round(v.oldest_age_seconds || 0)}s
                  </dd>
                </div>
              ))}
          </div>
        </>
      )}
    </section>
  );
}
