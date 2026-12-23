import { Controller, Get, Inject } from '@nestjs/common';
import { Concierge } from '../concierge';
import { Database, fail } from '../db';
import { HumanVerification } from '../human-verification';
import { RequestBudgets } from '../request-budgets';

@Controller('api/v1/health')
export class HealthController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(RequestBudgets) private budgets: RequestBudgets,
    @Inject(HumanVerification) private verification: HumanVerification,
    @Inject(Concierge) private concierge: Concierge,
  ) {}

  @Get('live')
  live() {
    return { status: 'live' };
  }

  @Get('ready')
  async ready() {
    try {
      await this.db.query('SELECT 1 FROM holds LIMIT 0');
      const n = (
        await this.db.query(
          "SELECT count(*)::int AS n FROM pgmigrations WHERE name IN ('1761300000000_event_studio','1792890000000_policy_knowledge','1795478400000_enable_rls_lockdown','1795478400001_policy_pgvector_hybrid_rag')",
        )
      ).rows[0].n;
      if (n < 4) throw new Error('MIGRATIONS_PENDING');
      if (this.budgets.enabled) await this.db.query('SELECT 1 FROM request_budget_windows LIMIT 0');
      if (this.verification.enabled)
        await this.db.query('SELECT 1 FROM consumed_verification_proofs LIMIT 0');
      if (this.verification.mode === 'turnstile')
        await this.db.query('SELECT 1 FROM turnstile_token_reservations LIMIT 0');
      if (this.concierge.holds)
        await this.db.query('SELECT 1 FROM consumed_concierge_approvals LIMIT 0');
      return { status: 'ready' };
    } catch {
      fail(503, 'DEPENDENCY_UNAVAILABLE', 'Database or migration is unavailable.');
    }
  }
}
