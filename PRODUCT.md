# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary — Event-goers (Buyers):** People browsing and booking tickets for movies, live concerts, and stand-up comedy shows, selecting numbered seats or standing tickets, completing checkout within a 10-minute hold window, and checking booking or policy details.
- **Primary — Event organizers (Admins):** Operators creating and publishing events, building curved-arc seating layouts, managing venues, inspecting booking contact snapshots, evaluating 7-day sales forecasts, and monitoring recovery and runtime telemetry.
- **Secondary — Portfolio evaluators & hiring engineers:** Technical reviewers visiting the live demo or running the app locally to experience the booking and admin workflows and verify transactional reliability.

## Product Purpose

TicketFlow is a PostgreSQL-authoritative event ticketing platform that handles end-to-end event discovery, interactive seat and standing selection, atomic 10-minute holds, simulated checkout and settlement, guided search, versioned cited policy Q&A, and organizer studio, forecasting, and operations workflows. Success means delivering a realistic consumer and organizer ticketing experience where transactional guarantees are clear, honest, and verifiable.

## Positioning

Transactional honesty and reliability: live database-authoritative seat locks, visible 10-minute hold deadlines, independent booking and payment settlement states, cited policy answers with safe abstention, and organizer 7-day sales forecasting with uncertainty ranges — integrated into a realistic ticketing workflow rather than treated as detached technical diagnostics.

## Operating Context

- **Buyer workflow:** Discovering events and sponsored spotlights, filtering by category/search or using guided search ("Find tickets"), choosing numbered seats on a curved-arc map or standing quantity (up to a 6-ticket cumulative limit), completing verification when challenged, submitting international phone contact details for simulated checkout, reviewing settlement state on `/bookings/[id]`, and checking versioned policy citations on `/policies/[revision]/[chunk]`.
- **Admin workflow:** Authoring and publishing events with curved-arc layouts in Event Studio, managing venues, reviewing immutable booking contact snapshots in the Booking Desk, running 7-day demand forecasts and what-if simulations in Forecasts, and monitoring recovery backlog and runtime telemetry in Operations.
- **Demo & evaluation context:** Hosted at `https://ticketflow-demo-flame.vercel.app` (and runnable locally at `http://localhost:3000` via Docker Compose) with optional 1-click Demo Buyer sign-in (`PUBLIC_DEMO_MODE=true`) and seeded buyer/admin accounts.

## Capabilities and Constraints

- **Application architecture:** Next.js 16 App Router + React 19 web frontend (`apps/web`), NestJS 11 modular monolith API + recovery worker (`apps/api`), shared contracts (`packages/contracts`), and PostgreSQL 18 (`db/`).
- **Catalog & currency:** Focused on movies, live concerts, and stand-up comedy with pricing in INR (rupees).
- **Simulated payments only:** Checkout simulates payment settlement with no real charges or external payment collection.
- **Transactional invariants:** Database-clock 10-minute hold expiry (`clock_timestamp()`, never extended by refresh or verification), 6-ticket cumulative cap, immutable venue/layout/contact snapshots, and independent booking, payment attempt, and late-success compensation states.
- **Security boundaries:** Dynamic Content-Security-Policy (`apps/web/proxy.ts`) and a host-isolated Cloudflare Turnstile verification iframe (`/verification-widget`).
- **Hosting constraints:** Zero-spend free-tier deployment kept warm via automated `/api/v1/health/live` health checks, with automatic frontend retry and skeleton loading if the API container restarts.
- **Open decision:** No formal accessibility conformance target (e.g., WCAG level) has been explicitly committed yet, though the codebase uses native `<dialog>` flows and keyboard navigation on the arc seat map.

## Brand Commitments

- **Name:** TicketFlow (`TicketFlow · Find your place`).
- **Domain scope:** INR pricing and movie, live concert, and stand-up comedy catalog.
- **Framing:** Realistic consumer and organizer ticketing product first, with unobtrusive demo affordances (such as 1-click Demo Buyer access and clear simulated-payment labeling) for evaluators.

## Evidence on Hand

- **Live demo:** `https://ticketflow-demo-flame.vercel.app`
- **Existing UI screenshots:** `docs/assets/discovery.png`, `docs/assets/seat-map.png`, `docs/assets/policy-assistant.png`, `docs/assets/admin-studio.png`, `docs/assets/admin-forecasts.png`
- **Technical documentation & benchmarks:** `docs/architecture.md`, `docs/database-schema.md`, `docs/api-contract.md`, `docs/security.md`, `docs/benchmarks.md`, `docs/adr/`
- **Verified engineering metrics in repo:** 71 multi-process concurrency/SIGKILL crash tests, 413,498-response load benchmark, 45-case Hybrid RAG 3-way ablation (`pgvector` HNSW + `tsvector` RRF), and 204-event (5,712 daily observations) 7-day sales forecasting evaluation.
- **Absences not to fabricate:** No real customer testimonials, real ticket sales revenue claims, press quotes, or live payment-gateway integrations.

## Product Principles

- **Realistic ticketing product first, portfolio demo second:** Every surface should read and operate like a genuine buyer or organizer tool; keep demo affordances helpful and unobtrusive.
- **Make transactional state unmistakable:** Keep hold deadlines, seat lock states, ticket caps, and independent booking/payment settlement outcomes transparent to the user.
- **Ground guidance in verifiable data:** Policy answers cite immutable versioned source chunks and abstain when unsupported; sales forecasts pair estimates with uncertainty intervals.
- **Honor real operational boundaries:** Preserve strict CSP/iframe isolation, clear simulated-payment framing, and resilient handling of verification challenges and cold-start wakeups.
