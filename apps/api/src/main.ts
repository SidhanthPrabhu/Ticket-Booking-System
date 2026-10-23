import { createApp } from './app';
createApp()
  .then((app) => app.listen(Number(process.env.PORT || 3001), '0.0.0.0'))
  .catch(() => {
    console.error('API_START_FAILED');
    process.exitCode = 1;
  });
