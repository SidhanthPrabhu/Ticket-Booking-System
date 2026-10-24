import 'reflect-metadata';
import { createApp } from '../../apps/api/src/app';
import { Database, Client, Row } from '../../apps/api/src/db';
import { Booking } from '../../apps/api/src/booking';
import { Recovery } from '../../apps/api/src/recovery';

// IPC is the only control channel. This executable is never an API route or production entrypoint.
if (
  process.env.NODE_ENV !== 'test' ||
  new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_test'
)
  throw new Error('Disposable database required.');
type Rule = { name: string; times?: number; sql?: string; wait?: boolean };
let rules: Rule[] = [],
  clock: string | undefined;
const gates = new Map<string, () => void>();
const send = (data: Row) => process.send?.(data);
async function main() {
  const app = await createApp();
  const db = app.get(Database),
    booking = app.get(Booking),
    recovery = app.get(Recovery);
  db.installTestControl({
    async checkpoint(name, c, details) {
      const rule = rules.find((r) => r.name === name && (r.times ?? 1) > 0);
      if (rule) rule.times = (rule.times ?? 1) - 1;
      // Isolation must be selected before the first query obtains a snapshot.
      if (name === 'transaction.begin' && rule?.sql && c) await c.query(rule.sql);
      const observation = c
        ? (
            await c.query(
              'SELECT pg_backend_pid() AS pid,transaction_timestamp() AS started,clock_timestamp() AS observed',
            )
          ).rows[0]
        : {};
      let resume: Promise<void> | undefined;
      if (rule?.wait) resume = new Promise<void>((resolve) => gates.set(name, resolve));
      send({ type: 'checkpoint', name, ...observation, details });
      if (resume) await resume;
      if (rule?.sql && name !== 'transaction.begin') {
        if (!c) throw new Error('SQL fault requires a transaction client.');
        await c.query(rule.sql);
      }
    },
    async decisionTime(c: Client) {
      const value = clock
        ? new Date(clock)
        : (await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
      send({ type: 'clock', value: value.toISOString() });
      return value;
    },
  });
  await app.listen(0, '127.0.0.1');
  process.on('message', async (message: any) => {
    if (message.type === 'resume') {
      gates.get(message.name)?.();
      gates.delete(message.name);
      return;
    }
    try {
      let result;
      switch (message.method) {
        case 'arm':
          rules = message.args.rules || [];
          clock = message.args.clock;
          result = true;
          break;
        case 'scenario':
          if (!['success', 'failure', 'late_success'].includes(message.args.value))
            throw new Error('Invalid scenario');
          process.env.SIMULATOR_SCENARIO = message.args.value;
          result = true;
          break;
        case 'expire':
          result = await booking.expireHold(message.args.id);
          break;
        case 'receive':
          result = await recovery.receive(message.args.event);
          break;
        case 'process':
          result = await recovery.process(message.args.id);
          break;
        case 'deliver':
          result = await recovery.deliver(message.args.id);
          break;
        case 'compensate':
          result = await recovery.compensate(message.args.id);
          break;
        case 'tick':
          result = await recovery.tick();
          break;
        case 'deadlock':
          result = await db.transaction(async (c) => {
            await c.query("SET LOCAL deadlock_timeout='50ms'");
            await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [message.args.first]);
            await db.checkpoint('deadlock.first', c);
            await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [message.args.second]);
          });
          break;
        default:
          throw new Error('Unknown harness method.');
      }
      send({ type: 'result', id: message.id, result: result ?? null });
    } catch (e: any) {
      send({ type: 'result', id: message.id, error: { code: e.code, message: e.message } });
    }
  });
  send({ type: 'ready', port: app.getHttpServer().address().port, processId: process.pid });
}
main().catch((e) => {
  send({ type: 'fatal', code: e.code || e.message });
  process.exit(1);
});
