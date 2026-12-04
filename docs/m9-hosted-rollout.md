# M9 hosted rollout (proposed reference — unverified)

Status: **Not started / deferred until M1–M8 hardening is complete.** Earlier M9 local verification, Quick Tunnel walkthrough, and Oracle staging rehearsal notes were explicitly reset as unverified so M9 can be executed fresh from a clean baseline.

## Oracle Cloud résumé deployment (candidate)

Candidate zero-spend target: Oracle Cloud Always Free compute (`VM.Standard.A1.Flex`, 2 OCPUs, 8 GB RAM, Ubuntu Arm) in the tenancy's home region. Signup requires account-owner identity and card verification. A1 capacity varies by region and Oracle can reclaim idle instances. [Oracle Free Tier FAQ](https://www.oracle.com/cloud/free/faq/) · [Always Free limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) · [VM setup](https://docs.oracle.com/en-us/iaas/Content/Compute/tutorials/first-linux-instance/overview.htm)

Ingress, TLS hostname provider (e.g., Caddy + DNS vs. Tailscale Serve/Funnel), public demo credentials, and live Turnstile activation will be finalized when M9 starts.

## Ingress and application boundary (design notes)

| Route | Proposed handling |
| --- | --- |
| Primary HTTPS app origin | Reverse proxy terminates TLS, strips caller-supplied forwarding headers, applies edge read-flood limits, routes `/` to Next.js and `/api/v1/*` directly to NestJS, and passes a trusted internal client-IP header for login/mutation budgets. |
| Separate HTTPS widget origin (`/verification-widget`) | Exposes only `/verification-widget` on a distinct hostname for the CSP-sandboxed Turnstile frame; returns `404` for all other paths. |
| Internal services | Docker network keeps API, worker, and PostgreSQL off public host ports. Dedicated persistent PostgreSQL volume with fictional data and private admin credentials. |

## Required M9 acceptance gates (pending)

1. Clean-checkout production build, zero high/critical runtime audit findings, full Jest + Chromium suites, and idempotent migration/seed/policy replay + `db:reconcile`.
2. Verified trusted-proxy client-IP attribution (spoofed headers ignored, distinct vs. shared NAT behavior tested).
3. Dedicated live Cloudflare Turnstile widget on hosted origins with real keyboard and screen-reader walkthrough and provider-outage degradation check.
4. Aggregate observability/telemetry review and tested rollback with database volume preserved. [M9 production rollout gate](bot-protection-plan.md#m9-production-rollout-gate)
