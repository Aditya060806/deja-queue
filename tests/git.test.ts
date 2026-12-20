import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveGit, gitExecutable, git } from '../src/repair/git.js';

// Supervisor-written: SonarQube Cloud flagged 23 calls that started `git` by name (typescript:S4036),
// so a directory early on PATH could put another program in its place during an unattended night.
// git now runs from one absolute path: DQ_GIT_PATH, else a fixed install location, else the first
// absolute PATH directory that holds it. Relative PATH entries such as "." are never searched.

const dir = path.resolve('.private', `git-tests-${crypto.randomBytes(4).toString('hex')}`);
const exe = process.platform === 'win32' ? 'git.exe' : 'git';

function fakeGitIn(name: string): string {
  const folder = path.join(dir, name);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, exe), '');
  return folder;
}

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('DQ_GIT_PATH wins, and must be an absolute path to an existing file', () => {
  const chosen = path.join(fakeGitIn('chosen'), exe);
  assert.strictEqual(resolveGit({ env: { DQ_GIT_PATH: chosen, PATH: fakeGitIn('other') }, fixed: [] }), chosen);
  assert.throws(() => resolveGit({ env: { DQ_GIT_PATH: 'git' }, fixed: [] }), /DQ_GIT_PATH must be an absolute path/);
  assert.throws(() => resolveGit({ env: { DQ_GIT_PATH: path.join(dir, 'missing', exe) }, fixed: [] }), /DQ_GIT_PATH .* does not exist/);
});

test('a fixed install location comes before PATH', () => {
  const fixed = path.join(fakeGitIn('program-files'), exe);
  assert.strictEqual(resolveGit({ env: { PATH: fakeGitIn('on-path') }, fixed: [path.join(dir, 'absent', exe), fixed] }), fixed);
});

test('PATH is searched in order, skipping relative entries and folders without git', () => {
  const cwdBefore = process.cwd();
  const relative = fakeGitIn('relative');
  const empty = path.join(dir, 'empty');
  fs.mkdirSync(empty, { recursive: true });
  const real = fakeGitIn('real');
  try {
    process.chdir(relative); // "." and "relative" would both find a git here
    const PATH = ['.', 'relative', '', empty, real].join(path.delimiter);
    assert.strictEqual(resolveGit({ env: { PATH }, fixed: [] }), path.join(real, exe));
    assert.strictEqual(resolveGit({ env: { Path: PATH }, fixed: [] }), path.join(real, exe), 'Windows spells it Path');
  } finally {
    process.chdir(cwdBefore);
  }
});

test('no git anywhere is an error that names DQ_GIT_PATH', () => {
  assert.throws(() => resolveGit({ env: { PATH: '.' }, fixed: [] }), /git was not found.*DQ_GIT_PATH/);
});

test('the real git resolves to an absolute path and runs', () => {
  const found = gitExecutable();
  assert.ok(path.isAbsolute(found), found);
  assert.strictEqual(gitExecutable(), found, 'resolved once');
  assert.match(git(['--version'], { encoding: 'utf8' }), /^git version /);
});
