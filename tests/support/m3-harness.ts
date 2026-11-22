import { fork, ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { resolve } from 'node:path';
import { Database, Row } from '../../apps/api/src/db';

export class Actor {
  readonly child: ChildProcess;
  readonly events: Row[] = [];
  port = 0;
  cookie = '';
  csrf = '';
  user!: Row;
  private listeners = new Set<() => void>();
  private requests = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  constructor() {
    this.child = fork(resolve('tests/support/m3-child.ts'), [], {
      execArgv: ['--import', 'tsx'],
      env: { ...process.env, NODE_ENV: 'test', SIMULATOR_SCENARIO: 'success' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    this.child.stdout?.on('data', () => undefined);
    this.child.stderr?.on('data', (data) => {
      // Errors are already sanitized by the API. Keep them for failed test diagnostics.
      this.events.push({ type: 'stderr', text: String(data) });
    });
    this.child.on('message', (event: any) => {
      this.events.push(event);
      if (event.type === 'ready') this.port = event.port;
      if (event.type === 'result') {
        const waiter = this.requests.get(event.id);
        this.requests.delete(event.id);
        if (event.error) waiter?.reject(Object.assign(new Error(event.error.message), event.error));
        else waiter?.resolve(event.result);
      }
      for (const notify of this.listeners) notify();
    });
    this.child.on('exit', () => {
      for (const waiter of this.requests.values()) waiter.reject(new Error('Actor exited.'));
      this.requests.clear();
      for (const notify of this.listeners) notify();
    });
  }
  async wait(predicate: (event: Row) => boolean, from = 0): Promise<Row> {
    const find = () => this.events.slice(from).find(predicate);
    if (find()) return find()!;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Actor barrier timed out: ${JSON.stringify(this.events.slice(-8))}`));
      }, 10000);
      const check = () => {
        const event = find();
        if (event) {
          cleanup();
          resolve(event);
        } else if (this.child.exitCode !== null || this.child.signalCode) {
          cleanup();
          reject(new Error('Actor exited before barrier.'));
        }
      };
      const cleanup = () => {
        clearTimeout(timer);
        this.listeners.delete(check);
      };
      this.listeners.add(check);
    });
  }
  async ready(email?: string) {
    if (!this.port) await this.wait((e) => e.type === 'ready');
    if (email) {
      if (this.user?.email === email) return this;
      if (this.user) {
        const logout = await this.http('POST', '/auth/logout', {});
        if (logout.status !== 204) throw new Error('Harness logout failed.');
        this.cookie = '';
        this.csrf = '';
      }
      const bootstrap = await this.http('GET', '/auth/csrf');
      const login = await this.http(
        'POST',
        '/auth/login',
        {
          email,
          password: process.env.SEED_BUYER_PASSWORD,
        },
        undefined,
        bootstrap.body.csrf_token,
      );
      if (login.status !== 200) throw new Error('Harness login failed.');
      this.csrf = login.body.csrf_token;
      this.user = login.body.user;
    }
    return this;
  }
  rpc(method: string, args: Row = {}): Promise<any> {
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.requests.set(id, { resolve, reject });
      this.child.send({ type: 'call', id, method, args });
    });
  }
  async arm(rules: Row[] = [], clock?: string) {
    await this.rpc('arm', { rules, clock });
    this.events.length = 0;
  }
  point(name: string, from = 0) {
    return this.wait((e) => e.type === 'checkpoint' && e.name === name, from);
  }
  resume(name: string) {
    this.child.send({ type: 'resume', name });
  }
  async kill() {
    if (this.child.exitCode !== null || this.child.signalCode) return;
    await new Promise<void>((resolve) => {
      this.child.once('exit', () => resolve());
      this.child.kill('SIGKILL');
    });
  }
  http(
    method: string,
    path: string,
    body?: unknown,
    key: string = randomUUID(),
    csrf = this.csrf,
    extraHeaders: Record<string, string> = {},
  ) {
    return new Promise<{ status: number; body: any; headers: Row }>((resolve, reject) => {
      const req = httpRequest(
        {
          hostname: '127.0.0.1',
          port: this.port,
          path: `/api/v1${path}`,
          method,
          headers: {
            Cookie: this.cookie,
            Origin: 'http://localhost:3000',
            'X-CSRF-Token': csrf,
            'Idempotency-Key': key,
            'Content-Type': 'application/json',
            ...extraHeaders,
          },
        },
        (res) => {
          const cookies = res.headers['set-cookie'];
          if (cookies) {
            const saved = new Map(
              this.cookie
                .split('; ')
                .filter(Boolean)
                .map((v) => [v.split('=')[0], v]),
            );
            for (const value of cookies) saved.set(value.split('=')[0], value.split(';')[0]);
            this.cookie = [...saved.values()].join('; ');
          }
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () =>
            resolve({
              status: res.statusCode!,
              body: data ? JSON.parse(data) : null,
              headers: res.headers,
            }),
          );
        },
      );
      req.setTimeout(15000, () => req.destroy(new Error('HTTP timeout')));
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
}

// Poll only an observable PostgreSQL predicate. Elapsed time never releases a race barrier.
export async function until(db: Database, sql: string, values: unknown[] = []) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const result = await db.query(sql, values);
    if (result.rows[0]?.ok) return result.rows[0];
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Database barrier timed out: ${sql}`);
}
export async function blocked(db: Database, pid: number) {
  await until(db, 'SELECT cardinality(pg_blocking_pids($1))>0 AS ok', [pid]);
}
