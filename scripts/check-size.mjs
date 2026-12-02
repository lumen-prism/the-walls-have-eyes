// Bundle size check (task 26.2). Usage: node scripts/check-size.mjs
//
// The budget is 150 KB of code. The two data snapshots are inlined into the service worker
// bundle (the extension cannot fetch its own files), so they are measured separately: code is
// the bundled JavaScript minus the bytes esbuild reports for src/data/*.json. Each snapshot
// has its own 100 KB limit. KB here is 1024 bytes, like the snapshot tests.
import { build } from 'esbuild';
import { statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleOptions } from './build.mjs';

export const CODE_BUDGET = 150 * 1024;
export const DATA_BUDGET = 100 * 1024;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Bundles the extension in memory and measures it.
 * @returns {Promise<{files: {file: string, total: number, data: number, code: number}[], code: number, data: number, snapshots: {file: string, bytes: number}[]}>}
 *   Sizes in bytes. `code` and `data` are sums over all bundles; `snapshots` are the files on disk.
 */
export async function measureBundles() {
  const files = [];
  for (const options of bundleOptions('/virtual')) {
    const result = await build({ ...options, write: false, metafile: true, logLevel: 'silent' });
    const [output] = Object.values(result.metafile.outputs);
    const total = result.outputFiles[0].contents.length;
    let data = 0;
    for (const [input, info] of Object.entries(output.inputs)) {
      if (input.startsWith('src/data/') && input.endsWith('.json')) data += info.bytesInOutput;
    }
    files.push({ file: options.outfile.split('/').slice(-2).join('/'), total, data, code: total - data });
  }
  const snapshots = ['trackers', 'psl'].map((name) => {
    const file = `src/data/${name}.snapshot.json`;
    return { file, bytes: statSync(join(root, file)).size };
  });
  return {
    files,
    code: files.reduce((sum, f) => sum + f.code, 0),
    data: files.reduce((sum, f) => sum + f.data, 0),
    snapshots
  };
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

async function main() {
  const m = await measureBundles();
  for (const f of m.files) console.log(`${f.file.padEnd(28)} total ${kb(f.total).padStart(9)}  code ${kb(f.code).padStart(9)}  inlined data ${kb(f.data).padStart(9)}`);
  console.log(`code: ${kb(m.code)} of ${kb(CODE_BUDGET)}`);
  console.log(`data, reported separately: ${kb(m.data)} inlined; ${m.snapshots.map((s) => `${s.file} ${kb(s.bytes)} of ${kb(DATA_BUDGET)}`).join('; ')}`);
  const problems = [];
  if (m.code >= CODE_BUDGET) problems.push(`code is ${kb(m.code)}, budget ${kb(CODE_BUDGET)}`);
  for (const s of m.snapshots) if (s.bytes >= DATA_BUDGET) problems.push(`${s.file} is ${kb(s.bytes)}, budget ${kb(DATA_BUDGET)}`);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('size check: ok');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
