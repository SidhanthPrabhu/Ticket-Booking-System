import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate } from './evaluation';

const args = process.argv.slice(2);
const check = args.length === 1 && args[0] === '--check';
const output = args.length === 2 && args[0] === '--output' ? args[1] : undefined;
if (!check && !output) {
  throw new Error('Usage: npm run forecast:evaluate -- --check | --output DIRECTORY');
}

const { report, csv } = evaluate();
const dir = output ?? 'docs/testing/m8';
const reportPath = join(dir, `${report.version}.json`);
const predictionsPath = join(dir, 'predictions-v1.csv');
const json = `${JSON.stringify(report, null, 2)}\n`;
if (check) {
  if (readFileSync(reportPath, 'utf8') !== json || readFileSync(predictionsPath, 'utf8') !== csv) {
    throw new Error('Recorded M8 evidence does not match the reproduced experiment.');
  }
  console.log(`Reproduced ${report.version} and ${predictionsPath}.`);
} else {
  mkdirSync(dir, { recursive: true });
  writeFileSync(reportPath, json, { flag: 'wx' });
  writeFileSync(predictionsPath, csv, { flag: 'wx' });
  console.log(`Wrote ${reportPath} and ${predictionsPath}.`);
}
