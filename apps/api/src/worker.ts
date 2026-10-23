import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app';
import { Recovery } from './recovery';
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      stopping = true;
    });
  const worker = app.get(Recovery);
  while (!stopping) {
    try {
      await worker.tick();
    } catch (e: any) {
      console.error(
        JSON.stringify({ component: 'worker', code: e.code || 'DEPENDENCY_UNAVAILABLE' }),
      );
    }
    if (!stopping) await new Promise((r) => setTimeout(r, 1000));
  }
  await app.close();
}
main().catch(() => {
  console.error('WORKER_START_FAILED');
  process.exitCode = 1;
});
