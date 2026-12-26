// Build a deployable release zip + notes.md from CHANGELOG.md for GitHub Releases.
// Usage: node scripts/package-release.mjs [--version X.Y.Z] [--out dist] [--notes notes.md]
import { readFileSync, readdirSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildZipBlob, crc32 } from '../public/zip.js';

const root = fileURLToPath(new URL('..', import.meta.url));

export function extractChangelogSection(changelog, version) {
  const lines = String(changelog).split(/\r?\n/);
  const heading = new RegExp(`^##\\s+v?${version.replace(/\./g, '\\.')}(?:\\s|$)`);
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return '';
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) { end = i; break; }
  }
  const body = lines.slice(start + 1, end).join('\n').trim();
  return `## ${version} 更新内容\n\n${body}\n\n[完整更新日志](CHANGELOG.md)`;
}

const EXCLUDE_DIRS = new Set(['node_modules', '.git', '.wrangler', '.edgeone', '.tef_dist', 'dist']);
const EXCLUDE_FILES = new Set(['.dev.vars']);

const SKIP_PREFIXES = ['health-report.md', 'scripts/.tmp-'];
export function shouldInclude(relPath) {
  const parts = relPath.split('/');
  if (parts.slice(0, -1).some((p) => EXCLUDE_DIRS.has(p))) return false;
  if (EXCLUDE_FILES.has(parts[parts.length - 1])) return false;
  return !SKIP_PREFIXES.some((p) => relPath === p || relPath.startsWith(p));
}

export function collectFiles(dir = root) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      if (EXCLUDE_DIRS.has(name)) continue;
      out.push(...collectFiles(full));
    } else {
      const rel = relative(root, full).split('\\').join(posix.sep);
      if (shouldInclude(rel)) out.push({ rel, full });
    }
  }
  return out;
}

export async function packageRelease({ version, outDir = join(root, 'dist') } = {}) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const ver = version || pkg.version;
  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const section = extractChangelogSection(changelog, ver)
    || `版本 ${ver} 的详细改动见 CHANGELOG.md。`;
  const notes = `${section}\n\n### 附件说明\n\n` +
    `- \`douyin-tool-${ver}.zip\`：完整源码与静态资源包，解压后可执行 \`npm ci && npm run deploy-cf\`（Cloudflare Workers）或参考 README 部署到 EdgeOne。\n` +
    `- \`SHA256SUMS.txt\`：压缩包 SHA-256 校验值。\n`;

  const prefix = `douyin-tool-${ver}/`;
  const entries = [];
  for (const { rel, full } of collectFiles()) {
    const bytes = new Uint8Array(readFileSync(full));
    entries.push({ name: prefix + rel, chunks: [bytes], size: bytes.length, crc: crc32(bytes) });
  }
  const zipBytes = new Uint8Array(await buildZipBlob(entries).arrayBuffer());
  mkdirSync(outDir, { recursive: true });
  const zipName = `douyin-tool-${ver}.zip`;
  const zipPath = join(outDir, zipName);
  writeFileSync(zipPath, zipBytes);
  const sha = createHash('sha256').update(zipBytes).digest('hex');
  writeFileSync(join(outDir, 'SHA256SUMS.txt'), `${sha}  ${zipName}\n`);
  writeFileSync(join(outDir, 'release-notes.md'), notes);
  return { version: ver, zipPath, zipName, notesPath: join(outDir, 'release-notes.md'), sha256: sha, files: entries.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const res = await packageRelease({
    version: opt('--version'),
    outDir: opt('--out') ? join(process.cwd(), opt('--out')) : undefined,
  });
  console.log(`packaged ${res.zipName}: ${res.files} files, sha256=${res.sha256}, notes=${res.notesPath}`);
}
