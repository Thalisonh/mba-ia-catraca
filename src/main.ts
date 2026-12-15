import { loadConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { seed } from './seed.js';
import { buildApp } from './server.js';
import { startBackgroundJobs } from './jobs.js';

const config = loadConfig();
const db = createPool(config.databaseUrl);

await migrate(db);
await seed(db);
const app = await buildApp(db, config);
const stopJobs = startBackgroundJobs(db, config, app.log);

const shutdown = async () => {
  stopJobs();
  await app.close();
  await db.end();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.port, host: '0.0.0.0' });
