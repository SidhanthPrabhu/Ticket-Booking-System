import { randomUUID } from 'node:crypto';
import { Database } from '../../apps/api/src/db';
import { Catalog } from '../../apps/api/src/catalog';
import { arcLayout } from '../../packages/contracts/src/layout';
import { publishPolicies } from './policies';

type TmdbMovie = {
  id: number;
  title?: string;
  overview?: string;
  original_language?: string;
  release_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
};

type MusicBrainzEvent = {
  id: string;
  name?: string;
  type?: string;
  disambiguation?: string;
  'life-span'?: { begin?: string };
  relations?: {
    type?: string;
    place?: {
      name?: string;
      address?: string;
      area?: { name?: string };
    };
    artist?: { name?: string };
  }[];
};

type SyncedItem = {
  title: string;
  category: 'MOVIE' | 'CONCERT' | 'STAND_UP';
  language: string;
  description: string;
  cover_image_url: string | null;
  venue: {
    name: string;
    address_line1: string;
    city: string;
    region: string | null;
    postal_code: string | null;
    country_code: string;
    timezone: string;
    venue_type: 'AUDITORIUM' | 'CINEMA' | 'CLUB' | 'OPEN_AIR';
  };
  seated: number;
  vip: number;
  standing: number;
  seatsPerRow: number;
  vipPrice: number;
  standardPrice: number;
  standingPrice: number;
  daysFromNow: number;
  hourIst: number;
  minuteIst?: number;
  durationMin: number;
  promotionPriority?: number;
};

function istShowTime(daysFromNow: number, hourIst: number, minuteIst = 0): Date {
  const base = new Date(Date.now() + daysFromNow * 86400000);
  return new Date(
    Date.UTC(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate(),
      hourIst - 5,
      minuteIst - 30,
      0,
      0,
    ),
  );
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  mr: 'Marathi',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  es: 'Spanish',
};

const CINEMA_VENUES = [
  {
    name: 'PVR IMAX, Forum Rex Walk',
    address_line1: '12 Brigade Road',
    city: 'Bengaluru',
    region: 'Karnataka',
    postal_code: '560001',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'CINEMA' as const,
  },
  {
    name: 'PVR Director’s Cut, Ambience Mall',
    address_line1: 'Nelson Mandela Marg, Vasant Kunj',
    city: 'New Delhi',
    region: 'Delhi',
    postal_code: '110070',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'CINEMA' as const,
  },
  {
    name: 'AMB Cinemas, Gachibowli',
    address_line1: 'Sarath City Capital Mall, Kondapur',
    city: 'Hyderabad',
    region: 'Telangana',
    postal_code: '500084',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'CINEMA' as const,
  },
];

const COMEDY_VENUES = [
  {
    name: 'The Habitat Comedy Club',
    address_line1: 'Oyo Townhouse, 3rd Road, Khar West',
    city: 'Mumbai',
    region: 'Maharashtra',
    postal_code: '400052',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'CLUB' as const,
  },
  {
    name: 'Good Shepherd Auditorium',
    address_line1: 'Museum Road, Shanthala Nagar',
    city: 'Bengaluru',
    region: 'Karnataka',
    postal_code: '560025',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'AUDITORIUM' as const,
  },
];

const CONCERT_FALLBACK_VENUES = [
  {
    name: 'Jayamahal Palace Grounds',
    address_line1: '1 Jayamahal Main Road',
    city: 'Bengaluru',
    region: 'Karnataka',
    postal_code: '560046',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'OPEN_AIR' as const,
  },
  {
    name: 'Mahalakshmi Lawns',
    address_line1: 'Nagar Road, Kharadi',
    city: 'Pune',
    region: 'Maharashtra',
    postal_code: '411014',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    venue_type: 'OPEN_AIR' as const,
  },
];

function cleanText(input: string | undefined, fallback: string, maxLen: number): string {
  const trimmed = (input ?? '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return fallback;
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1).trimEnd()}…` : trimmed;
}

async function tmdbGet<T>(path: string, apiKey: string): Promise<T> {
  const isBearer = apiKey.startsWith('eyJ') || apiKey.length > 64;
  const separator = path.includes('?') ? '&' : '?';
  const url = isBearer
    ? `https://api.themoviedb.org/3${path}`
    : `https://api.themoviedb.org/3${path}${separator}api_key=${encodeURIComponent(apiKey)}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (isBearer) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`TMDB HTTP ${res.status}`);
  return (await res.json()) as T;
}

function tmdbImageUrl(movie: TmdbMovie): string | null {
  if (movie.backdrop_path) return `https://image.tmdb.org/t/p/w1280${movie.backdrop_path}`;
  if (movie.poster_path) return `https://image.tmdb.org/t/p/w780${movie.poster_path}`;
  return null;
}

async function fetchWikipediaImage(pageTitle: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent':
            'TicketFlowDemo/0.2.0 (https://github.com/SidhanthPrabhu/Ticket-Booking-System)',
        },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      thumbnail?: { source?: string };
      originalimage?: { source?: string };
    };
    const src = data.thumbnail?.source || data.originalimage?.source || null;
    return src && src.startsWith('https://upload.wikimedia.org/') ? src : null;
  } catch {
    return null;
  }
}

async function fetchTmdbPersonPhoto(name: string, apiKey: string): Promise<string | null> {
  try {
    const data = await tmdbGet<{ results?: { profile_path?: string | null }[] }>(
      `/search/person?query=${encodeURIComponent(name)}&language=en-US&page=1`,
      apiKey,
    );
    const first = (data.results ?? []).find((p) => p.profile_path);
    return first?.profile_path ? `https://image.tmdb.org/t/p/w780${first.profile_path}` : null;
  } catch {
    return null;
  }
}

async function fetchWikimediaSearchImage(query: string): Promise<string | null> {
  try {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6` +
      `&gsrsearch=${encodeURIComponent(query)}&prop=imageinfo&iiprop=url|mime&iiurlwidth=960&format=json`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'TicketFlowDemo/0.2.0 (https://github.com/SidhanthPrabhu/Ticket-Booking-System)',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          { imageinfo?: { thumburl?: string; url?: string; mime?: string }[] }
        >;
      };
    };
    const pages = Object.values(data.query?.pages ?? {});
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      if (info.mime !== 'image/jpeg' && info.mime !== 'image/png') continue;
      const src = info.thumburl || info.url || null;
      if (src && src.startsWith('https://upload.wikimedia.org/')) return src;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchTmdbSearchPoster(query: string, apiKey: string): Promise<string | null> {
  try {
    const data = await tmdbGet<{ results?: TmdbMovie[] }>(
      `/search/movie?query=${encodeURIComponent(query)}&language=en-US&page=1`,
      apiKey,
    );
    const first = (data.results ?? []).find((m) => m.backdrop_path || m.poster_path);
    return first ? tmdbImageUrl(first) : null;
  } catch {
    return null;
  }
}

async function fetchTmdbItems(apiKey: string, region: string): Promise<SyncedItem[]> {
  const items: SyncedItem[] = [];

  // 1. Live Now Playing Movies
  const nowPlaying = await tmdbGet<{ results?: TmdbMovie[] }>(
    `/movie/now_playing?region=${encodeURIComponent(region)}&language=en-US&page=1`,
    apiKey,
  );
  const movies = (nowPlaying.results ?? []).filter((m) => m.title && m.overview).slice(0, 6);
  movies.forEach((movie, idx) => {
    const venue = CINEMA_VENUES[idx % CINEMA_VENUES.length];
    items.push({
      title: cleanText(movie.title, 'Now Playing Feature', 180),
      category: 'MOVIE',
      language: LANGUAGE_NAMES[movie.original_language ?? 'en'] ?? 'English',
      description: cleanText(
        movie.overview,
        'Currently playing in theatres. Choose numbered VIP or standard cinema seats.',
        500,
      ),
      cover_image_url: tmdbImageUrl(movie),
      venue,
      seated: 72,
      vip: 16,
      standing: 0,
      seatsPerRow: 12,
      vipPrice: 65000 + (idx % 3) * 10000,
      standardPrice: 42000 + (idx % 3) * 5000,
      standingPrice: 42000,
      daysFromNow: 4 + idx * 2,
      hourIst: [16, 19, 20, 21, 18, 20][idx % 6],
      minuteIst: [0, 30, 0, 15, 30, 30][idx % 6],
      durationMin: 150,
      promotionPriority: idx === 0 ? 45 : undefined,
    });
  });

  // 2. Live Stand-up Comedy Specials (TMDB keyword 9716 = stand-up comedy)
  const standup = await tmdbGet<{ results?: TmdbMovie[] }>(
    `/discover/movie?with_keywords=9716&sort_by=popularity.desc&language=en-US&page=1`,
    apiKey,
  );
  const specials = (standup.results ?? []).filter((m) => m.title && m.overview).slice(0, 4);
  specials.forEach((show, idx) => {
    const venue = COMEDY_VENUES[idx % COMEDY_VENUES.length];
    items.push({
      title: cleanText(show.title, 'Stand-Up Live', 180),
      category: 'STAND_UP',
      language: LANGUAGE_NAMES[show.original_language ?? 'en'] ?? 'English',
      description: cleanText(
        show.overview,
        'Live stand-up comedy showcase with numbered club and front-row seating.',
        500,
      ),
      cover_image_url: tmdbImageUrl(show),
      venue,
      seated: 48,
      vip: 12,
      standing: 0,
      seatsPerRow: 8,
      vipPrice: 129900,
      standardPrice: 79900,
      standingPrice: 79900,
      daysFromNow: 6 + idx * 3,
      hourIst: [19, 20, 21, 19][idx % 4],
      minuteIst: [30, 0, 0, 0][idx % 4],
      durationMin: 95,
      promotionPriority: idx === 0 ? 35 : undefined,
    });
  });

  return items;
}

async function fetchMusicBrainzConcerts(): Promise<SyncedItem[]> {
  const url =
    'https://musicbrainz.org/ws/2/event?query=(type:Concert%20OR%20type:Festival)%20AND%20begin:[2026-01-01%20TO%202029-12-31]&limit=15&fmt=json';
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'TicketFlowDemo/0.2.0 (https://github.com/SidhanthPrabhu/Ticket-Booking-System)',
  };
  let res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
  if (res.status === 503) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
  }
  if (!res.ok) throw new Error(`MusicBrainz HTTP ${res.status}`);
  const data = (await res.json()) as { events?: MusicBrainzEvent[] };

  const seen = new Set<string>();
  const concerts: SyncedItem[] = [];

  for (const ev of data.events ?? []) {
    const rawTitle = cleanText(ev.name, '', 180);
    if (
      !rawTitle ||
      /\b(19|200|201|202[0-5])\d\b/.test(rawTitle) ||
      seen.has(rawTitle.toLowerCase())
    )
      continue;
    seen.add(rawTitle.toLowerCase());

    const placeRel = ev.relations?.find((r) => r.place?.name);
    const artistNames = (ev.relations ?? [])
      .map((r) => r.artist?.name)
      .filter((n): n is string => Boolean(n))
      .slice(0, 3);

    const fallbackVenue = CONCERT_FALLBACK_VENUES[concerts.length % CONCERT_FALLBACK_VENUES.length];
    const venue = placeRel?.place?.name
      ? {
          name: cleanText(placeRel.place.name, fallbackVenue.name, 140),
          address_line1: cleanText(
            placeRel.place.address,
            placeRel.place.area?.name || fallbackVenue.address_line1,
            180,
          ),
          city: cleanText(placeRel.place.area?.name, fallbackVenue.city, 80),
          region: null,
          postal_code: null,
          country_code: 'IN',
          timezone: 'Asia/Kolkata',
          venue_type: (ev.type === 'Festival' ? 'OPEN_AIR' : 'AUDITORIUM') as
            'OPEN_AIR' | 'AUDITORIUM',
        }
      : fallbackVenue;

    const descParts = [
      ev.type === 'Festival' ? 'Live music festival' : 'Live concert performance',
      artistNames.length ? `featuring ${artistNames.join(', ')}` : null,
      ev.disambiguation ? `(${ev.disambiguation})` : null,
      'with numbered seating and standing floor access.',
    ].filter(Boolean);

    concerts.push({
      title: rawTitle,
      category: 'CONCERT',
      language: 'English',
      description: cleanText(
        descParts.join(' '),
        'Live concert performance with numbered seating and standing floor access.',
        500,
      ),
      cover_image_url: artistNames[0] ? await fetchWikipediaImage(artistNames[0]) : null,
      venue,
      seated: 60,
      vip: 16,
      standing: 120,
      seatsPerRow: 12,
      vipPrice: 280000,
      standardPrice: 175000,
      standingPrice: 99900,
      daysFromNow: 8 + concerts.length * 3,
      hourIst: 19,
      minuteIst: 0,
      durationMin: 160,
      promotionPriority: concerts.length === 0 ? 40 : undefined,
    });

    if (concerts.length >= 6) break;
  }

  return concerts;
}

export async function syncLiveCatalog(db: Database) {
  const adminRow = (await db.query("SELECT id FROM users WHERE email='admin@example.test'"))
    .rows[0];
  if (!adminRow) throw new Error('Run npm run db:seed before syncing live events.');
  const adminId = adminRow.id as string;
  const catalog = new Catalog(db);

  const collected: SyncedItem[] = [];
  const tmdbKey = (process.env.TMDB_API_KEY ?? '').trim();
  const tmdbRegion = (process.env.TMDB_REGION ?? 'IN').trim().toUpperCase() || 'IN';

  if (tmdbKey) {
    try {
      const tmdbItems = await fetchTmdbItems(tmdbKey, tmdbRegion);
      collected.push(...tmdbItems);
      console.log(`TMDB (${tmdbRegion}): fetched ${tmdbItems.length} movies & stand-up shows.`);
    } catch (err) {
      console.warn(`TMDB sync skipped: ${err instanceof Error ? err.message : 'network error'}`);
    }
  } else {
    console.log(
      'TMDB_API_KEY not set — skipping TMDB movies & stand-up (set it in .env to enable).',
    );
  }

  try {
    const concerts = await fetchMusicBrainzConcerts();
    collected.push(...concerts);
    console.log(`MusicBrainz: fetched ${concerts.length} concerts & festivals.`);
  } catch (err) {
    console.warn(
      `MusicBrainz sync skipped: ${err instanceof Error ? err.message : 'network error'}`,
    );
  }

  let created = 0;
  let updatedImages = 0;
  let skipped = 0;
  const now = Date.now();

  for (const item of collected) {
    const existingRow = (
      await db.query('SELECT id, cover_image_url FROM events WHERE title=$1', [item.title])
    ).rows[0] as { id: string; cover_image_url: string | null } | undefined;
    if (existingRow) {
      if (!existingRow.cover_image_url && item.cover_image_url) {
        await db.query(
          'UPDATE events SET cover_image_url=$1, updated_at=clock_timestamp() WHERE id=$2',
          [item.cover_image_url, existingRow.id],
        );
        updatedImages++;
      } else {
        skipped++;
      }
      continue;
    }

    let venue = (await db.query('SELECT id FROM venues WHERE name=$1', [item.venue.name])).rows[0];
    if (!venue) {
      venue = await catalog.saveVenue(adminId, null, {
        name: item.venue.name,
        address_line1: item.venue.address_line1,
        address_line2: null,
        city: item.venue.city,
        region: item.venue.region,
        postal_code: item.venue.postal_code,
        country_code: item.venue.country_code,
        timezone: item.venue.timezone,
        venue_type: item.venue.venue_type,
      });
    }

    const event = await catalog.createEvent(adminId, {
      title: item.title,
      description: item.description,
      category: item.category,
      language: item.language,
      cover_image_url: item.cover_image_url,
    });

    const starts = istShowTime(item.daysFromNow, item.hourIst, item.minuteIst ?? 0).getTime();
    const perf = await catalog.configure(adminId, event.id, null, {
      venue_id: venue.id,
      label: item.category === 'MOVIE' ? 'Evening screening' : 'Main show',
      starts_at: new Date(starts).toISOString(),
      ends_at: new Date(starts + item.durationMin * 60000).toISOString(),
      sales_open_at: new Date(now - 86400000).toISOString(),
      sales_close_at: new Date(starts - 60000).toISOString(),
      ...arcLayout(
        {
          seated: item.seated,
          vip: item.vip,
          standing: item.standing,
          seatsPerRow: item.seatsPerRow,
          vipPrice: item.vipPrice,
          standardPrice: item.standardPrice,
          standingPrice: item.standingPrice,
          stageLabel: item.category === 'MOVIE' ? 'SCREEN' : 'STAGE',
        },
        randomUUID,
      ),
    });

    await catalog.publish(perf.id, { expected_configuration_version: 1 });

    if (item.promotionPriority !== undefined) {
      await catalog.promote(event.id, {
        expected_version: 1,
        promoted: true,
        sponsor_name: null,
        promotion_priority: item.promotionPriority,
      });
    }
    created++;
  }

  // Enrich curated seeded events and any remaining events missing artwork
  const curatedLookups: {
    title: string;
    tmdbQuery?: string;
    tmdbPerson?: string;
    wikiPage?: string;
    commonsQuery?: string;
  }[] = [
    { title: 'Dune: Part Two (IMAX 70mm)', tmdbQuery: 'Dune: Part Two' },
    { title: 'Interstellar — 10th Anniversary IMAX', tmdbQuery: 'Interstellar' },
    { title: 'Kantara: A Legend Chapter-1', tmdbQuery: 'Kantara' },
    {
      title: 'A.R. Rahman — The Wonderment Tour',
      tmdbPerson: 'A. R. Rahman',
      wikiPage: 'A. R. Rahman',
      commonsQuery: 'A. R. Rahman concert',
    },
    {
      title: 'Prateek Kuhad — Silhouettes Tour',
      tmdbPerson: 'Prateek Kuhad',
      wikiPage: 'Prateek Kuhad',
      commonsQuery: 'acoustic guitar live concert stage',
    },
    {
      title: 'Ritviz & Nucleya — Baaraat Live',
      tmdbPerson: 'Nucleya',
      wikiPage: 'Nucleya',
      commonsQuery: 'electronic music festival stage lights',
    },
    {
      title: 'Zakir Khan — Papa Yaar Live',
      tmdbQuery: 'Zakir Khan: Tathastu',
      tmdbPerson: 'Zakir Khan',
      wikiPage: 'Zakir Khan (comedian)',
    },
    {
      title: 'Biswa Kalyan Rath — Mood Kharaab',
      tmdbPerson: 'Biswa Kalyan Rath',
      wikiPage: 'Biswa Kalyan Rath',
    },
    {
      title: 'Kenny Sebastian — Professor of Tomfoolery',
      tmdbPerson: 'Kenny Sebastian',
      wikiPage: 'Kenny Sebastian',
    },
    {
      title: 'Diljit Dosanjh — Dil-Luminati Tour',
      tmdbPerson: 'Diljit Dosanjh',
      wikiPage: 'Diljit Dosanjh',
    },
    {
      title: 'An Evening in Motion',
      tmdbQuery: 'Hans Zimmer: Live in Prague',
    },
  ];

  for (const lookup of curatedLookups) {
    const row = (
      await db.query('SELECT id, cover_image_url FROM events WHERE title=$1', [lookup.title])
    ).rows[0] as { id: string; cover_image_url: string | null } | undefined;
    if (!row || row.cover_image_url) continue;

    let imageUrl: string | null = null;
    if (lookup.tmdbQuery && tmdbKey) {
      imageUrl = await fetchTmdbSearchPoster(lookup.tmdbQuery, tmdbKey);
    }
    if (!imageUrl && lookup.tmdbPerson && tmdbKey) {
      imageUrl = await fetchTmdbPersonPhoto(lookup.tmdbPerson, tmdbKey);
    }
    if (!imageUrl && lookup.wikiPage) {
      imageUrl = await fetchWikipediaImage(lookup.wikiPage);
    }
    if (!imageUrl && lookup.commonsQuery) {
      imageUrl = await fetchWikimediaSearchImage(lookup.commonsQuery);
    }
    if (imageUrl) {
      await db.query(
        'UPDATE events SET cover_image_url=$1, updated_at=clock_timestamp() WHERE id=$2',
        [imageUrl, row.id],
      );
      updatedImages++;
    }
  }

  // Backfill any remaining synced events (e.g. MusicBrainz concerts/festivals) that still lack artwork
  const missingRows = (
    await db.query(
      'SELECT id, title, category FROM events WHERE cover_image_url IS NULL ORDER BY created_at',
    )
  ).rows as { id: string; title: string; category: string }[];

  const concertFilmBackdrops = [
    'Metallica: Through the Never',
    'Queen Rock Montreal',
    'Stop Making Sense',
    'Coldplay: Live 2012',
    'Pink Floyd: Pulse',
    'Taylor Swift: The Eras Tour',
  ];

  const tmdbConcertBackdrops: string[] = [];
  if (missingRows.length && tmdbKey) {
    for (const filmTitle of concertFilmBackdrops) {
      const url = await fetchTmdbSearchPoster(filmTitle, tmdbKey);
      if (url && !tmdbConcertBackdrops.includes(url)) tmdbConcertBackdrops.push(url);
    }
  }

  for (let i = 0; i < missingRows.length; i++) {
    const row = missingRows[i];
    const searchName = row.title.split(/[:—(]/)[0].trim();
    let imageUrl: string | null = null;
    if (tmdbKey && row.category === 'MOVIE') {
      imageUrl = await fetchTmdbSearchPoster(searchName, tmdbKey);
    }
    if (!imageUrl && tmdbKey && row.category === 'CONCERT') {
      imageUrl = await fetchTmdbPersonPhoto(searchName, tmdbKey);
    }
    if (!imageUrl && tmdbConcertBackdrops.length > 0) {
      imageUrl = tmdbConcertBackdrops[i % tmdbConcertBackdrops.length];
    }
    if (imageUrl) {
      await db.query(
        'UPDATE events SET cover_image_url=$1, updated_at=clock_timestamp() WHERE id=$2',
        [imageUrl, row.id],
      );
      updatedImages++;
    }
  }

  console.log(
    `Live catalog sync complete: ${created} added, ${updatedImages} artwork images attached, ${skipped} already up to date.`,
  );

  try {
    const published = await publishPolicies(db, 'hybrid');
    console.log(
      `Hybrid RAG policy index synced: revision=${published.revision}, chunks=${published.chunks}, model=${published.embedding_model}.`,
    );
  } catch (err) {
    console.warn(
      `Hybrid RAG policy index sync skipped: ${err instanceof Error ? err.message : 'unknown error'}`,
    );
  }
}

if (require.main === module) {
  const db = new Database();
  syncLiveCatalog(db)
    .finally(() => db.pool.end())
    .catch((err) => {
      console.error('SYNC_LIVE_FAILED:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
