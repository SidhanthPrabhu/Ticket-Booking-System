# Event discovery and studio verification — 2026-10-24

Scope: user-requested post-M2 product extension, recorded in ADR-007. This does not mark the M3 controlled concurrency/crash matrix complete.

## Implemented behavior

- Redesigned discovery with category-specific artwork, search, movie/stand-up/concert filters and top promotional banners. Sponsor names are shown explicitly.
- Event cards and Explore actions open seating in a native dialog. Reserve opens a separate contact/checkout dialog; refresh restores its hold URL. Escape/close and keyboard focus handling are included; the seat map scrolls internally on narrow screens.
- Phone is required for new checkout in the UI/API and on database booking inserts. The number is normalized but not SMS-verified. Historical null contacts stay readable/recoverable. Entering a phone is not proof of ownership or bot prevention.
- Admin event metadata/promotions and venue creation/editing use optimistic versions. Venue directory supports addresses, cities, country, timezone and auditorium/cinema/club/open-air types. Published performance location/layout/price snapshots stay immutable.
- Draft arc-layout builder supports total seats, VIP count, standard seats, seats per row, standing capacity, prices, duration and venue selection, with a preview. Zero VIP and standing-only layouts are supported. Studio maximum is 1,000 numbered seats within map bounds; arbitrary geometry editing remains outside this extension.
- Admin booking desk offers event/performance/status/search filters, pagination, stored contact snapshots, allocated seats and simulated totals; public/buyer access is denied.
- CLI demo seeding adds fictional movie/comedy events and venues once. Existing accounts, bookings, prices and layouts are preserved. Integration fixtures retain one base event for isolated assertions.

## Verification log

- First run: all three forward migrations succeeded against disposable PostgreSQL 18. 36 Jest cases passed: 31 database integration, 3 client retry, 2 layout cases. Reconciliation runs after every database case.
- Typecheck passed. Production contracts/API/Next build and image packaging passed.
- Closing database/client/layout run: **37/37 passed** (32 PostgreSQL integration, 3 client retry, 2 layout cases). This includes settlement of a simulated historical null-phone booking and microsecond-distinct booking pagination.
- Initial browser runs exposed ambiguous sign-in/select test selectors; selectors now target the modal form and accessible combobox roles. Those failures did not establish an API/inventory error. A later 7/8 run exposed an actual single-control loading-state focus escape; the dialog now explicitly wraps forward/backward Tab, with a network barrier to exercise the loading state deterministically.
- Closing Chromium run: **8/8 passed in 34.4 seconds**, including checkout/refresh, standing booking, draft publication/editing, narrow viewport, logout/login, deterministic loading-state focus wrapping/return, sponsor banner/contact inspection, and venue creation with a 37-seat/9-VIP movie layout.
- Final production build/type compilation and formatting checks passed. Reviewed discovery and seating screenshots. Local Markdown targets/fences and Git whitespace checks passed; generated browser reports/screenshots and .env remain ignored. Test database services were removed; the loopback demo remains running for review.
- Post-browser demo reconciliation passed: `consistent: true`, `violations: []`. API/database health checks are healthy; API, worker and web are running. No commit/push was performed.

## Reproduce

Use README's `npm ci`, disposable database tests, typecheck/format, `docker compose up --build -d` and Playwright Docker commands. Eight browser cases exercise booking, focus/navigation, the sponsor banner, booking contacts and venue/movie layout creation. Tests create fictional records; generated screenshots/reports are ignored. Credentials are read only from the local environment.

The historical M2 and dependency-maintenance reports remain records of their own source revisions. This extension intentionally changes their historical source hashes; those manifests are not rewritten.
