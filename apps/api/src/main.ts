import { createApp } from './app';
import { Concierge } from './concierge';
import { HumanVerification } from './human-verification';
import { Recovery } from './recovery';
import { RequestBudgets } from './request-budgets';
import { startRecoveryLoop, type RunningWorkerLoop } from './worker-loop';

async function main() {
  const app = await createApp();
  let embeddedWorker: RunningWorkerLoop | undefined;
  if (process.env.EMBEDDED_WORKER === 'true') {
    embeddedWorker = startRecoveryLoop({
      recovery: app.get(Recovery),
      budgets: app.get(RequestBudgets),
      verification: app.get(HumanVerification),
      concierge: app.get(Concierge),
    });
  }
  await app.listen(Number(process.env.PORT || 3001), '0.0.0.0');

  if (embeddedWorker) {
    let shuttingDown = false;
    const shutdown = async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      await embeddedWorker?.stop();
      await app.close();
    };
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void shutdown());
  }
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
