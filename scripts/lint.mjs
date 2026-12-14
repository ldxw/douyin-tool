// Cheap, dependency-free guard rails: syntax on every script, a single source of
// truth for the asset version, and no stray debug logging in the Worker.
// node scripts/lint.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const problems = [];

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  if (name === 'node_modules' || name === '.git' || name === '.wrangler') return [];
  const full = join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : [full];
});

const files = [
  ...walk(join(root, 'src')),
  ...walk(join(root, 'scripts')),
  ...walk(join(root, 'public')).filter((f) => f.endsWith('.js')),
].filter((f) => /\.(js|mjs)$/.test(f));

for (const file of files) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.status !== 0) problems.push(`syntax: ${relative(root, file)}\n${res.stderr.trim()}`);
}

// The Worker must not print to stdout on the request path; console.error is the
// only allowed channel (it lands in `wrangler tail`).
for (const file of walk(join(root, 'src')).filter((f) => f.endsWith('.js'))) {
  const source = readFileSync(file, 'utf8');
  if (/console\.(log|debug|info)\(/.test(source)) problems.push(`debug log left in ${relative(root, file)}`);
}

// Cache busting only works when index.html and package.json agree.
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const html = readFileSync(join(root, 'public/index.html'), 'utf8');
const stamped = [...html.matchAll(/\?v=([\w.-]+)/g)].map((m) => m[1]);
if (!stamped.length) problems.push('index.html has no ?v= asset stamp');
for (const version of new Set(stamped)) {
  if (version !== pkg.version) problems.push(`index.html stamps ${version}, package.json says ${pkg.version}`);
}

// The CSP is what keeps injected share text from calling out to arbitrary hosts.
const headers = readFileSync(join(root, 'public/_headers'), 'utf8');
for (const directive of ["script-src 'self'", 'object-src \'none\'', "frame-ancestors 'none'"]) {
  if (!headers.includes(directive)) problems.push(`_headers lost "${directive}"`);
}

if (problems.length) {
  console.error(`lint failed (${problems.length})\n\n${problems.join('\n\n')}`);
  process.exit(1);
}
console.log(`lint ok — ${files.length} files checked, asset version ${pkg.version}`);