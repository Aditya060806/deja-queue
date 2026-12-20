import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const VERIFICATION_FILES = [
  'tests/',
  'sample/',
  'src/verify/',
  'src/experiments/',
  'src/receiver/',
  'src/repair/',
  'src/worker/invoice-worker.ts',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'src/workflows/',
  'src/cli/',
  'tirion-settings.toml',
  '.sonarcloud.properties'
];

function walkDir(dir: string, fileList: string[] = []): string[] {
  if (!fs.existsSync(dir)) return fileList;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const res = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(res, fileList);
    } else if (entry.isFile()) {
      fileList.push(res);
    }
  }
  return fileList;
}

// Plain code-unit order, the order Array.prototype.sort() used before. Saved run manifests are
// compared with new ones, so a locale-aware order would make an intact checkout look changed.
export function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function hashVerificationFiles(root: string, entries: string[] = VERIFICATION_FILES): Record<string, string> {
  const result: Record<string, string> = {};
  const absoluteRoot = path.resolve(root);

  for (const entry of entries) {
    const cleanEntry = entry.replace(/\\/g, '/');
    const absolutePath = path.resolve(absoluteRoot, cleanEntry);

    if (!fs.existsSync(absolutePath)) {
      continue;
    }

    const stat = fs.statSync(absolutePath);
    if (stat.isDirectory() || cleanEntry.endsWith('/')) {
      const files = walkDir(absolutePath);
      for (const file of files) {
        const rel = path.relative(absoluteRoot, file).replace(/\\/g, '/');
        const content = fs.readFileSync(file);
        const hash = crypto.createHash('sha256').update(content).digest('hex');
        result[rel] = hash;
      }
    } else if (stat.isFile()) {
      const rel = path.relative(absoluteRoot, absolutePath).replace(/\\/g, '/');
      const content = fs.readFileSync(absolutePath);
      const hash = crypto.createHash('sha256').update(content).digest('hex');
      result[rel] = hash;
    }
  }

  const sortedResult: Record<string, string> = {};
  const sortedKeys = Object.keys(result).sort(byCodeUnit);
  for (const key of sortedKeys) {
    sortedResult[key] = result[key];
  }

  return sortedResult;
}

export function compareManifests(before: Record<string, string>, after: Record<string, string>): {
  intact: boolean;
  changed: string[];
  added: string[];
  removed: string[];
} {
  const beforeKeys = new Set(Object.keys(before));
  const afterKeys = new Set(Object.keys(after));

  const changed: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];

  for (const key of afterKeys) {
    if (!beforeKeys.has(key)) {
      added.push(key);
    } else if (before[key] !== after[key]) {
      changed.push(key);
    }
  }

  for (const key of beforeKeys) {
    if (!afterKeys.has(key)) {
      removed.push(key);
    }
  }

  changed.sort(byCodeUnit);
  added.sort(byCodeUnit);
  removed.sort(byCodeUnit);

  const intact = changed.length === 0 && added.length === 0 && removed.length === 0;

  return {
    intact,
    changed,
    added,
    removed
  };
}
