import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app';
import { Recovery } from './recovery';
import { RequestBudgets } from './request-budgets';
import { HumanVerification } from './human-verification';
import { Concierge } from './concierge';
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      stopping = true;
    });
  const worker = app.get(Recovery);
  const budgets = app.get(RequestBudgets);
  const verification = app.get(HumanVerification);
  const concierge = app.get(Concierge);
  let cleanup: Promise<unknown> | undefined;
  let nextCleanup = 0;
  while (!stopping) {
    if (budgets.enabled && !cleanup && Date.now() >= nextCleanup) {
      nextCleanup = Date.now() + 60_000;
      cleanup = Promise.allSettled([budgets.cleanup(), verification.cleanup(), concierge.cleanup()])
        .then((results) => {
          if (results.some((result) => result.status === 'rejected'))
            console.error(
              JSON.stringify({ component: 'abuse_control_cleanup', code: 'CLEANUP_FAILED' }),
            );
        })
        .finally(() => {
          cleanup = undefined;
        });
    }
    try {
      await worker.tick();
    } catch (e: any) {
      console.error(
        JSON.stringify({ component: 'worker', code: e.code || 'DEPENDENCY_UNAVAILABLE' }),
      );
    }
    if (!stopping) await new Promise((r) => setTimeout(r, 1000));
  }
  await cleanup;
  await app.close();
}
main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      component: 'worker',
      code: 'WORKER_START_FAILED',
      reason: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    }),
  );
  process.exitCode = 1;
});
