# ADR-010: Zero-Spend Hosted Release Topology

- **Status:** Accepted
- **Decision:** Deploy the public portfolio demo on a zero-spend stack: Vercel Hobby (`apps/web` with two distinct `.vercel.app` hostnames for `APP_ORIGIN` and `TURNSTILE_WIDGET_ORIGIN`), Render Free Docker web service (`apps/api` with `EMBEDDED_WORKER=true`), Supabase Free PostgreSQL (Supavisor Session Pooler IPv4 + TLS + default-deny RLS on all 28 tables), and Cloudflare Turnstile Free.
- **Rationale:** Preserves every security and correctness boundary (same-origin cookies/CSRF, HMAC-signed proxy IP forwarding, cross-origin CSP-sandboxed Turnstile iframe, durable background recovery) at \$0/month while keeping local Docker Compose unchanged.
- **Consequences:** Render Free containers spin down after 15 minutes of inactivity (~45–60s cold start), and `EMBEDDED_WORKER=true` handles recovery inside the API container with graceful `BeforeApplicationShutdown` draining.
