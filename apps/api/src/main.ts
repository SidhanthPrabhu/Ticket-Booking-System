import { createApp } from './app';

createApp()
  .then((app) => app.listen(Number(process.env.PORT || 3001), '0.0.0.0'))
  .catch((error: unknown) => {
    console.error(
      JSON.stringify({
        component: 'api',
        code: 'API_START_FAILED',
        reason: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
      }),
    );
    process.exitCode = 1;
  });
