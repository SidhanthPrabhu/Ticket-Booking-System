# GitHub and next-chat handoff

Date: 2026-11-07. Repository: `SidhanthPrabhu/Ticket-Booking-System`; working branch `main`. The user will push. Use actual Git status/history/remote state rather than copying a commit hash from this document.

## Included state

M6 is complete in the explicitly approved **source-backed policy Q&A** scope. Versioned policy storage/import, exact citations, conservative topic selection and abstention are delivered. Final runtime evidence: 177/177 regressions, 13/13 Chromium flows and a 120-case inspected replay. Gemini remains selected, but buyer-facing free-form synthesis is deferred/unaccepted. Previous failed/pending evaluations remain retained; lifetime reservation snapshot is 75. No bot provider or M7 action is enabled.

Root [AGENTS.md](../AGENTS.md) carries recurring instructions: preserve Git/demo state and accepted rules, zero spending, data/privacy/model boundaries, verification/evidence standards, learning-guide maintenance and authorization for commit/push. The [implementation plan](implementation-plan.md) and [decisions](decisions.md) carry current status; [bot protection](bot-protection-plan.md) carries the next task's scope. Historical milestone statements remain dated history.

## Publication checks

[Retained audit results](testing/github-handoff-checks.json) record the staged-tree checks and historical/generated-reference distinctions.

The handoff checks cover the prospective/staged Git tree, not just a working-directory scan: intended M6 files, credential exclusions, private-key/API-key patterns, compressed evidence, evidence-manifest references/hashes, documentation paths, whitespace and file sizes. Four sanitized closing logs have exact-path ignore exceptions so evidence manifests remain complete after cloning. Raw tool spacing is preserved through five exact-path whitespace attributes; no source-wide whitespace exemption or evidence rewriting. Historical document/source hashes are checked against their Git versions or retained source archives rather than falsely matching them to today’s edited files. Dependencies, private `.env`, runtime ledger, artifacts/build output and local database state remain excluded.

No application behavior changed during this Git/instructions preparation. M6's retained runtime checks are the verification basis; no new model calls or duplicated application-test run is claimed. [Separate packaging manifests](testing/github-handoff-source.sha256) describe the instruction/handoff changes without modifying historical milestone manifests.

## User Git steps

Inspect the handoff before publication:

```bash
git status --short
git diff --cached --stat
git log -3 --oneline
```

If the changes are staged but not committed, create a local commit first:

```bash
git commit -m "Complete source-backed M6 and prepare bot-protection handoff"
```

Once the local commit is present and the tree is clean, push yourself:

```bash
git push origin main
```

Do not force-push or overwrite unexpected remote commits. No working secrets are needed in GitHub. On a new checkout, follow README to initialize a private `.env` and install dependencies; source-backed Q&A works without a Gemini API key. Evaluation snapshots are evidence, not an empty/new allowance: preserve the private operator ledger if evaluations resume.

## Short prompt for the next chat

```text
Work in /home/sidhanth/project. Follow AGENTS.md and read the current implementation plan and docs/bot-protection-plan.md. Implement the bot-protection readiness step before M7 actions, starting with shared server-side request budgets. Validate it in isolated tests, update the project records, and identify any live-provider activation that still needs configuration or approval. Keep M7 actions unstarted.
```

This prompt does not depend on the pre-push commit hash. The next chat must inspect the actual local/remote Git state, so it remains valid after the user's push.
