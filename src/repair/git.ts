// git runs from one absolute path. Starting it by name would let any directory that comes earlier on
// PATH, writable by another program, put its own "git" in its place during an unattended night
// (SonarQube typescript:S4036). The path is DQ_GIT_PATH when set, else the usual install location,
// else the first absolute PATH directory that holds git; relative PATH entries such as "." are
// never searched.
import { execFileSync, ExecFileSyncOptions, ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let cachedGit: string | undefined;

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function resolveGit(opts: { env?: NodeJS.ProcessEnv; fixed?: string[]; platform?: NodeJS.Platform } = {}): string {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const name = platform === 'win32' ? 'git.exe' : 'git';

  const chosen = env.DQ_GIT_PATH;
  if (chosen) {
    if (!path.isAbsolute(chosen)) throw new Error('DQ_GIT_PATH must be an absolute path to git');
    if (!isFile(chosen)) throw new Error(`DQ_GIT_PATH ${chosen} does not exist`);
    return chosen;
  }

  const fixed = opts.fixed ?? (platform === 'win32'
    ? [env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)']]
        .filter((dir): dir is string => Boolean(dir))
        .map(dir => path.join(dir, 'Git', 'cmd', 'git.exe'))
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git']);
  const installed = fixed.find(isFile);
  if (installed) return installed;

  for (const entry of (env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (!entry || !path.isAbsolute(entry)) continue;
    const candidate = path.join(entry, name);
    if (isFile(candidate)) return candidate;
  }
  throw new Error('git was not found; install git or set DQ_GIT_PATH to its absolute path');
}

// The git executable for this process, resolved once.
export function gitExecutable(): string {
  cachedGit ??= resolveGit();
  return cachedGit;
}

export function git(args: readonly string[], options: ExecFileSyncOptionsWithStringEncoding): string;
export function git(args: readonly string[], options?: ExecFileSyncOptions): string | Buffer;
export function git(args: readonly string[], options?: ExecFileSyncOptions): string | Buffer {
  return execFileSync(gitExecutable(), args, options);
}
