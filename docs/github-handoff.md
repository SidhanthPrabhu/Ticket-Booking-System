# GitHub and next-chat handoff

Updated 2026-11-22. Repository `SidhanthPrabhu/Ticket-Booking-System`, branch `main`. Check the current local and remote refs before publishing.

## M8 publication

M8 delivers a reproducible seven-day ticket-sales comparison using fictional data. The admin view is under **Manage events → Forecasts**. The versioned report and row-level evidence accompany the evaluator, tests and Compose verification overlay. Verification passed 199 Jest tests and 15 Chromium flows, with clean inventory and history reconciliation. Live forecasting requires real aggregate sales history and a fresh evaluation. [M8 report and reproduction](testing/m8-forecasting.md)

Review the staged files, then commit and push:

```bash
git status --short --branch
git diff --cached --check
git diff --cached --stat
git commit -m "Complete M8 ticket-sales forecasting experiment"
git push origin main
```

Initialize a private `.env` on a new checkout using the [README setup](../README.md#run-locally). The versioned M8 artifacts are generated from fictional aggregates. Private configuration, runtime ledgers, database state and disposable reports belong in the local paths listed in the [repository policy](repository-policy.md#keep-these-local).

## Resume after M8

Read [AGENTS.md](../AGENTS.md), the [implementation plan](implementation-plan.md) and the [decision register](decisions.md). M9 is the next milestone when authorized. Its production rollout checks include the actual hosting and proxy configuration, request limits, monitoring, and real-widget accessibility. The private Gemini ledger remains at 75 reserved attempts, with buyer-facing synthesis deferred. [M9 rollout gate](bot-protection-plan.md#m9-production-rollout-gate)

## Historical M6 publication evidence

The original M6 handoff and the eight files in its [source manifest](testing/github-handoff-source.sha256) match the Git tree at `eb0c81f83813bc2204f291a4ee71ebf257365c41`. Inspect the original handoff with `git show eb0c81f:docs/github-handoff.md`. The [M6 audit results](testing/github-handoff-checks.json) describe that historical publication.
