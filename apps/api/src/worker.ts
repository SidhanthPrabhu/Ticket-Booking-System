import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app';
import { Recovery } from './recovery';
import { RequestBudgets } from './request-budgets';
import { HumanVerification } from './human-verification';
import { Concierge } from './concierge';
import { Identity } from './identity';
import { Policy } from './policy';
import { startRecoveryLoop } from './worker-loop';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const loop = startRecoveryLoop({
    recovery: app.get(Recovery),
    budgets: app.get(RequestBudgets),
    verification: app.get(HumanVerification),
    concierge: app.get(Concierge),
    identity: app.get(Identity),
    policy: app.get(Policy),
  });
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await loop.stop();
    await app.close();
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void shutdown());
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
