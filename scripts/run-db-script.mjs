import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const name = process.argv[2];
if (!name || !/^[a-z0-9-]+$/.test(name)) {
  console.error('Usage: node scripts/run-db-script.mjs <seed|policies|reconcile>');
  process.exit(1);
}

const compiled = resolve(process.cwd(), `apps/api/dist/db/scripts/${name}.js`);
const tsxBin = resolve(process.cwd(), 'node_modules/.bin/tsx');
const source = resolve(process.cwd(), `db/scripts/${name}.ts`);

const useCompiled =
  existsSync(compiled) && (process.env.NODE_ENV === 'production' || !existsSync(tsxBin));
const cmd = useCompiled ? process.execPath : tsxBin;
const args = [useCompiled ? compiled : source, ...process.argv.slice(3)];

const result = spawnSync(cmd, args, { stdio: 'inherit', env: process.env });
process.exit(result.status ?? 1);
