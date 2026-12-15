import { createApp } from './app';
import { Concierge } from './concierge';
import { HumanVerification } from './human-verification';
import { Identity } from './identity';
import { Policy } from './policy';
import { Recovery } from './recovery';
import { RequestBudgets } from './request-budgets';
import { EmbeddedWorkerHost, startRecoveryLoop } from './worker-loop';

async function main() {
  const app = await createApp();
  if (process.env.EMBEDDED_WORKER === 'true') {
    app.get(EmbeddedWorkerHost).attach(
      startRecoveryLoop({
        recovery: app.get(Recovery),
        budgets: app.get(RequestBudgets),
        verification: app.get(HumanVerification),
        concierge: app.get(Concierge),
        identity: app.get(Identity),
        policy: app.get(Policy),
      }),
    );
  }
  await app.listen(Number(process.env.PORT || 3001), '0.0.0.0');
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      component: 'api',
      code: 'API_START_FAILED',
      reason: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    }),
  );
  process.exitCode = 1;
});
