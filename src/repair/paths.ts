export const ALLOWED_REPAIR_PATHS = ['src/worker/child-worker.ts'];

export const PROTECTED_PATHS = [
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
  'tirion-settings.toml',
  'AGENTS.md',
  'sonar-project.properties',
  '.github/',
  'src/workflows/',
  'src/cli/',
  '.sonarcloud.properties',
  '.gitignore',
  'runs/'
];

export function checkChangedPaths(
  changed: string[],
  allowed: string[] = ALLOWED_REPAIR_PATHS,
  protectedPaths: string[] = PROTECTED_PATHS
): {
  ok: boolean;
  noChanges: boolean;
  rejected: Array<{ path: string; reason: 'protected' | 'outside_allowlist' }>;
} {
  const normalized = changed.map(p => p.replace(/\\/g, '/').replace(/^\.\//, ''));
  const uniqueNormalized = Array.from(new Set(normalized));
  const noChanges = uniqueNormalized.length === 0;

  const rejected: Array<{ path: string; reason: 'protected' | 'outside_allowlist' }> = [];

  for (const p of uniqueNormalized) {
    let isProtected = false;
    for (const prot of protectedPaths) {
      if (prot.endsWith('/')) {
        const prefix = prot.slice(0, -1);
        if (p === prefix || p.startsWith(prot)) {
          isProtected = true;
          break;
        }
      } else {
        if (p === prot) {
          isProtected = true;
          break;
        }
      }
    }

    if (isProtected) {
      rejected.push({ path: p, reason: 'protected' });
      continue;
    }

    let isAllowed = false;
    for (const alw of allowed) {
      if (alw.endsWith('/')) {
        const prefix = alw.slice(0, -1);
        if (p === prefix || p.startsWith(alw)) {
          isAllowed = true;
          break;
        }
      } else {
        if (p === alw) {
          isAllowed = true;
          break;
        }
      }
    }

    if (!isAllowed) {
      rejected.push({ path: p, reason: 'outside_allowlist' });
    }
  }

  const ok = !noChanges && rejected.length === 0 && uniqueNormalized.every(p => {
    return allowed.some(alw => {
      if (alw.endsWith('/')) {
        const prefix = alw.slice(0, -1);
        return p === prefix || p.startsWith(alw);
      } else {
        return p === alw;
      }
    });
  });

  return {
    ok,
    noChanges,
    rejected
  };
}
