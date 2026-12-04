import { Injectable } from '@nestjs/common';

export interface TelemetrySnapshot {
  uptime_seconds: number;
  http: {
    requests_total: number;
    status_2xx: number;
    status_4xx: number;
    status_429: number;
    status_5xx: number;
  };
  budgets: {
    admitted: number;
    throttled: number;
    catalog_mode: 'edge' | 'postgres';
  };
  verification: {
    mode: string;
    challenges_issued: number;
    exchanges_succeeded: number;
    exchanges_rejected: number;
    provider_errors: number;
    proofs_consumed: number;
  };
  policy: {
    extractive_answers: number;
    synthesized_answers: number;
    synthesis_fallbacks: number;
    abstentions: number;
  };
}

// Sanitized aggregate counters only: never store IPs, emails, tokens, or request bodies.
@Injectable()
export class Telemetry {
  private readonly startedAt = Date.now();
  private readonly counters = {
    http_total: 0,
    http_2xx: 0,
    http_4xx: 0,
    http_429: 0,
    http_5xx: 0,
    budget_admitted: 0,
    budget_throttled: 0,
    verification_challenges: 0,
    verification_exchanges_ok: 0,
    verification_exchanges_rejected: 0,
    verification_provider_errors: 0,
    verification_proofs_consumed: 0,
    policy_extractive: 0,
    policy_synthesized: 0,
    policy_fallbacks: 0,
    policy_abstentions: 0,
  };

  recordHttp(status: number) {
    this.counters.http_total++;
    if (status >= 200 && status < 400) this.counters.http_2xx++;
    else if (status === 429) {
      this.counters.http_4xx++;
      this.counters.http_429++;
    } else if (status >= 400 && status < 500) this.counters.http_4xx++;
    else if (status >= 500) this.counters.http_5xx++;
  }

  recordBudget(outcome: 'admitted' | 'throttled') {
    if (outcome === 'admitted') this.counters.budget_admitted++;
    else this.counters.budget_throttled++;
  }

  recordVerification(
    event: 'challenge' | 'exchange_ok' | 'exchange_rejected' | 'provider_error' | 'proof_consumed',
  ) {
    if (event === 'challenge') this.counters.verification_challenges++;
    else if (event === 'exchange_ok') this.counters.verification_exchanges_ok++;
    else if (event === 'exchange_rejected') this.counters.verification_exchanges_rejected++;
    else if (event === 'provider_error') this.counters.verification_provider_errors++;
    else this.counters.verification_proofs_consumed++;
  }

  recordPolicy(outcome: 'extractive' | 'synthesized' | 'fallback' | 'abstain') {
    if (outcome === 'extractive') this.counters.policy_extractive++;
    else if (outcome === 'synthesized') this.counters.policy_synthesized++;
    else if (outcome === 'fallback') this.counters.policy_fallbacks++;
    else this.counters.policy_abstentions++;
  }

  snapshot(catalogMode: 'edge' | 'postgres', verificationMode: string): TelemetrySnapshot {
    return {
      uptime_seconds: Math.floor((Date.now() - this.startedAt) / 1000),
      http: {
        requests_total: this.counters.http_total,
        status_2xx: this.counters.http_2xx,
        status_4xx: this.counters.http_4xx,
        status_429: this.counters.http_429,
        status_5xx: this.counters.http_5xx,
      },
      budgets: {
        admitted: this.counters.budget_admitted,
        throttled: this.counters.budget_throttled,
        catalog_mode: catalogMode,
      },
      verification: {
        mode: verificationMode,
        challenges_issued: this.counters.verification_challenges,
        exchanges_succeeded: this.counters.verification_exchanges_ok,
        exchanges_rejected: this.counters.verification_exchanges_rejected,
        provider_errors: this.counters.verification_provider_errors,
        proofs_consumed: this.counters.verification_proofs_consumed,
      },
      policy: {
        extractive_answers: this.counters.policy_extractive,
        synthesized_answers: this.counters.policy_synthesized,
        synthesis_fallbacks: this.counters.policy_fallbacks,
        abstentions: this.counters.policy_abstentions,
      },
    };
  }
}
