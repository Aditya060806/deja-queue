import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ScenarioDefinition, ScenarioId } from '../experiments/scenarios.js';

interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: string[];
  noNewline: boolean;
}

interface ParsedDiff {
  hunks: Hunk[];
}

function parseDiff(diff: string): ParsedDiff {
  const diffClean = diff.replaceAll('\r\n', '\n');
  const diffLines = diffClean.split('\n');
  const fileLines = diffLines.filter(l => l.startsWith('diff --git '));
  if (fileLines.length !== 1) {
    throw new Error('Diff must name exactly one file');
  }

  const hunks: Hunk[] = [];
  let currentHunk: Hunk | null = null;

  for (const line of diffLines) {
    if (line.startsWith('@@ ')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!m) throw new Error(`Invalid hunk header: ${line}`);
      if (currentHunk) hunks.push(currentHunk);
      currentHunk = {
        oldStart: Number.parseInt(m[1], 10),
        oldCount: m[2] !== undefined ? Number.parseInt(m[2], 10) : 1,
        newStart: Number.parseInt(m[3], 10),
        newCount: m[4] !== undefined ? Number.parseInt(m[4], 10) : 1,
        lines: [],
        noNewline: false
      };
    } else if (currentHunk) {
      if (line.startsWith(' ') || line.startsWith('-') || line.startsWith('+')) {
        currentHunk.lines.push(line);
      } else if (line.startsWith('\\ No newline at end of file')) {
        currentHunk.noNewline = true;
      }
    }
  }
  if (currentHunk) hunks.push(currentHunk);
  if (hunks.length === 0) {
    throw new Error('No hunks found in diff');
  }
  return { hunks };
}

function applyHunk(result: string[], hunk: Hunk, lineOffset: number): number {
  const targetIdx = hunk.oldStart - 1 + lineOffset;
  const contextOrRemoved: string[] = [];
  const replacement: string[] = [];

  for (const l of hunk.lines) {
    const code = l[0];
    const content = l.slice(1);
    if (code === ' ' || code === '-') {
      contextOrRemoved.push(content);
    }
    if (code === ' ' || code === '+') {
      replacement.push(content);
    }
  }

  for (let i = 0; i < contextOrRemoved.length; i++) {
    const origLine = result[targetIdx + i];
    if (origLine !== contextOrRemoved[i]) {
      throw new Error(`Hunk context mismatch at line ${targetIdx + i + 1}: expected ${JSON.stringify(contextOrRemoved[i])}, got ${JSON.stringify(origLine)}`);
    }
  }

  result.splice(targetIdx, contextOrRemoved.length, ...replacement);
  return replacement.length - contextOrRemoved.length;
}

/** Applies a single-file unified diff strictly to original content. */
export function applyPatch(original: string, diff: string): string {
  const origClean = original.replaceAll('\r\n', '\n');
  const origEndsWithNewline = origClean.endsWith('\n');
  const origLines = origClean.split('\n');
  if (origEndsWithNewline && origLines.length > 0 && origLines[origLines.length - 1] === '') {
    origLines.pop();
  }

  const { hunks } = parseDiff(diff);
  let lineOffset = 0;
  const result = [...origLines];
  let lastHunkNoNewline = false;

  for (const hunk of hunks) {
    const delta = applyHunk(result, hunk, lineOffset);
    lineOffset += delta;
    lastHunkNoNewline = hunk.noNewline;
  }

  const shouldEndWithNewline = lastHunkNoNewline ? false : origEndsWithNewline;
  return result.join('\n') + (shouldEndWithNewline ? '\n' : '');
}

export interface LabWorkerInfo {
  blob: string;
  sha256: string;
  source: string;
}

export interface LabOriginalInfo extends LabWorkerInfo {
  path: string;
}

export interface LabCandidate {
  id: string;
  runId: string;
  caseId: string;
  attempt: number;
  scenario: ScenarioId;
  frozenCase: ScenarioDefinition;
  caseSha256: string;
  title: string | null;
  baseRevision: string;
  candidateRevision: string;
  tirionSessionId: string | null;
  verdict: string;
  reasons: string[];
  outcome: 'verified' | 'rejected';
  review: string;
  diffFile: string;
  diffSha256: string;
  diff: string;
  worker: LabWorkerInfo;
  receiptFile: string;
  controlSeed: number | null;
  recordedAt: string | null;
  recorded: {
    regression: { original: string; candidate: string };
    controls: Array<{ id: string; verdict: string }>;
    originalControls: Array<{ id: string; verdict: string }>;
    suite: { typecheck: number | null; tests: number | null; reproduce: number | null };
  } | null;
  pullRequest: { number: number; url: string } | null;
  analysis: { status: string | null; gate: string | null; analyzedRevision: string | null; url: string | null } | null;
}

export interface LabUnreviewedWorker {
  id: string;
  sha256: string;
}

export interface LabCatalog {
  original: LabOriginalInfo;
  candidates: LabCandidate[];
  unreviewed: LabUnreviewedWorker[];
  problems: string[];
  defaultCandidate: string | null;
}

export interface LabWorkerFiles {
  original: string;
  byBlob: Record<string, string>;
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256String(str: string): string {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function readJsonFile(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function loadApprovals(root: string): { workers: Record<string, { outcome: 'verified' | 'rejected'; note: string; sha256: string }>; originalBlob?: string; originalFile?: string; originalSha256?: string; originalNote?: string } {
  const workers: Record<string, { outcome: 'verified' | 'rejected'; note: string; sha256: string }> = {};
  let originalBlob: string | undefined;
  let originalFile: string | undefined;
  let originalSha256: string | undefined;
  let originalNote: string | undefined;
  const runsDir = path.join(root, 'runs');
  if (!fs.existsSync(runsDir)) return { workers };

  for (const runName of fs.readdirSync(runsDir)) {
    const appFile = path.join(runsDir, runName, 'approved-workers.json');
    const appData = readJsonFile(appFile) as {
      workers?: Record<string, { outcome: 'verified' | 'rejected'; note: string; sha256: string }>;
      original?: { blob?: string; file?: string; sha256?: string; note?: string }
    } | null;
    if (appData) {
      if (appData.workers) {
        Object.assign(workers, appData.workers);
      }
      if (appData.original?.blob) {
        originalBlob = appData.original.blob;
      }
      if (appData.original?.file) {
        originalFile = appData.original.file;
      }
      if (appData.original?.sha256) {
        originalSha256 = appData.original.sha256;
      }
      if (appData.original?.note) {
        originalNote = appData.original.note;
      }
    }
  }
  return { workers, originalBlob, originalFile, originalSha256, originalNote };
}

function checkOriginal(root: string): { original: LabOriginalInfo; mismatch: boolean; problems: string[] } {
  const problems: string[] = [];
  const { originalBlob: approvedOrigBlob, originalFile, originalSha256 } = loadApprovals(root);
  const origFile = originalFile ?? 'child-worker.original.ts';
  const runsDir = path.join(root, 'runs');
  let runNameForOriginal = '';
  for (const r of fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : []) {
    if (fs.existsSync(path.join(runsDir, r, origFile))) {
      runNameForOriginal = r;
      break;
    }
  }
  const origAbs = runNameForOriginal ? path.join(runsDir, runNameForOriginal, origFile) : path.join(root, 'runs', 'lab-review-20261221', origFile);
  const origRel = path.relative(root, origAbs).replaceAll('\\', '/');
  const origRaw = fs.existsSync(origAbs) ? fs.readFileSync(origAbs, 'utf8') : '';
  const origSource = origRaw.replaceAll('\r\n', '\n');
  const computedSha256 = sha256String(origSource);

  if (originalSha256 && computedSha256 !== originalSha256) {
    problems.push(`Original worker ${origRel} SHA-256 mismatch with review record`);
  }

  const original: LabOriginalInfo = {
    path: origRel,
    blob: approvedOrigBlob ?? sha256String(origSource),
    sha256: computedSha256,
    source: origSource
  };

  const mismatch = (originalSha256 !== undefined && computedSha256 !== originalSha256) || (approvedOrigBlob === undefined);
  return { original, mismatch, problems };
}

interface AttemptRecord {
  runId: string;
  caseId: string;
  attempt: number;
}

function findAttempts(root: string): AttemptRecord[] {
  const attempts: AttemptRecord[] = [];
  const runsDir = path.join(root, 'runs');
  if (!fs.existsSync(runsDir)) return attempts;

  for (const runId of fs.readdirSync(runsDir)) {
    const casesDir = path.join(runsDir, runId, 'cases');
    if (!fs.existsSync(casesDir)) continue;
    for (const caseId of fs.readdirSync(casesDir)) {
      const caseDirPath = path.join(casesDir, caseId);
      if (!fs.statSync(caseDirPath).isDirectory()) continue;
      for (const file of fs.readdirSync(caseDirPath)) {
        const m = /^repair-a(\d+)\.json$/.exec(file);
        if (m) {
          attempts.push({ runId, caseId, attempt: Number.parseInt(m[1], 10) });
        }
      }
    }
  }
  return attempts;
}

interface ProcessedAttempt {
  candidate?: LabCandidate;
  unreviewed?: LabUnreviewedWorker;
  problem?: string;
}

function readReceipt(receiptPath: string): { title: string | null; originalRevision: string } {
  const data = readJsonFile(receiptPath) as { title?: string; originalRevision?: string } | null;
  return {
    title: data?.title ?? null,
    originalRevision: data?.originalRevision ?? ''
  };
}

function readVerification(verificationPath: string): { controlSeed: number | null; recordedAt: string | null; recorded: unknown } {
  const verJson = readJsonFile(verificationPath) as { controlSeed?: number; startedAt?: string; regression?: unknown; controls?: Array<{ id: string; verdict: string }>; originalControls?: Array<{ id: string; verdict: string }>; suite?: { typecheck?: { exitCode?: number }; tests?: { exitCode?: number }; reproduce?: { exitCode?: number } } } | null;
  if (!verJson) return { controlSeed: null, recordedAt: null, recorded: null };

  const controlSeed = verJson.controlSeed ?? null;
  const recordedAt = verJson.startedAt ?? null;
  let recorded: unknown = null;
  if (verJson.regression) {
    recorded = {
      regression: {
        original: (verJson.regression as { original?: { verdict?: string } }).original?.verdict ?? 'FAIL',
        candidate: (verJson.regression as { candidate?: { verdict?: string } }).candidate?.verdict ?? 'PASS'
      },
      controls: (verJson.controls || []).map(c => ({ id: c.id, verdict: c.verdict })),
      originalControls: (verJson.originalControls || []).map(c => ({ id: c.id, verdict: c.verdict })),
      suite: {
        typecheck: verJson.suite?.typecheck?.exitCode ?? null,
        tests: verJson.suite?.tests?.exitCode ?? null,
        reproduce: verJson.suite?.reproduce?.exitCode ?? null
      }
    };
  }
  return { controlSeed, recordedAt, recorded };
}

function readPublish(publishPath: string): { number: number; url: string } | null {
  const pubJson = readJsonFile(publishPath) as { prNumber?: number; prUrl?: string } | null;
  if (pubJson && pubJson.prNumber !== undefined && pubJson.prUrl !== undefined) {
    return { number: pubJson.prNumber, url: pubJson.prUrl };
  }
  return null;
}

function readAnalysis(analysisPath: string): { status: string | null; gate: string | null; analyzedRevision: string | null; url: string | null } | null {
  const anJson = readJsonFile(analysisPath) as { status?: string; gate?: string; analyzedRevision?: string; url?: string } | null;
  if (!anJson) return null;
  return {
    status: anJson.status ?? null,
    gate: anJson.gate ?? null,
    analyzedRevision: anJson.analyzedRevision ?? null,
    url: anJson.url ?? null
  };
}

function processAttempt(
  root: string,
  att: AttemptRecord,
  original: LabOriginalInfo,
  workersMap: Record<string, { outcome: 'verified' | 'rejected'; note: string; sha256: string }>
): ProcessedAttempt {
  const { runId, caseId, attempt } = att;
  const caseDirPath = path.join(root, 'runs', runId, 'cases', caseId);
  const diffFileName = `candidate-a${attempt}.diff`;
  const diffFilePath = path.join(caseDirPath, diffFileName);
  const relDiffPath = `runs/${runId}/cases/${caseId}/${diffFileName}`;

  const repairFile = path.join(caseDirPath, `repair-a${attempt}.json`);
  const repairJson = readJsonFile(repairFile) as { status?: string; diffSha256?: string; candidateRevision?: string; tirion?: { tirionSessionId?: string } } | null;
  if (!repairJson || repairJson.status !== 'PROPOSED') return {};
  if (!fs.existsSync(diffFilePath)) return {};

  let diffBuf: Buffer;
  let diffContent = '';
  try {
    diffBuf = fs.readFileSync(diffFilePath);
    diffContent = diffBuf.toString('utf8');
  } catch {
    return { problem: `${relDiffPath}: cannot read diff file` };
  }

  const diffHash = sha256Buffer(diffBuf);
  if (diffHash !== repairJson.diffSha256) {
    return { problem: `${relDiffPath}: SHA-256 mismatch` };
  }

  const diffLines = diffContent.replaceAll('\r\n', '\n').split('\n');
  const gitDiffLines = diffLines.filter(l => l.startsWith('diff --git '));
  if (gitDiffLines.length !== 1 || !gitDiffLines[0].includes('src/worker/child-worker.ts')) {
    return { problem: `${relDiffPath}: does not change only src/worker/child-worker.ts` };
  }

  let rebuiltSource = '';
  try {
    rebuiltSource = applyPatch(original.source, diffContent);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'diff application failed';
    return { problem: `${relDiffPath}: ${msg}` };
  }

  const rebuiltSha256 = sha256String(rebuiltSource);

  let matchedApprovalKey: string | undefined;
  for (const [blobKey, entry] of Object.entries(workersMap)) {
    if (entry.sha256 === rebuiltSha256) {
      matchedApprovalKey = blobKey;
      break;
    }
  }

  if (!matchedApprovalKey) {
    return {
      unreviewed: {
        id: `${runId}/${caseId}/a${attempt}`,
        sha256: rebuiltSha256
      }
    };
  }

  const rebuiltBlob = matchedApprovalKey;

  let indexMatchValid = false;
  for (const line of diffLines) {
    if (line.startsWith('index ')) {
      const parts = line.slice(6).split('..');
      if (parts.length === 2) {
        const oldPrefix = parts[0].trim();
        const newPrefix = parts[1].trim().slice(0, oldPrefix.length);
        if (original.blob.startsWith(oldPrefix) && rebuiltBlob.startsWith(newPrefix)) {
          indexMatchValid = true;
        }
      }
    }
  }
  if (!indexMatchValid) {
    return { problem: `${relDiffPath}: blob prefix mismatch in index line` };
  }

  const caseJsonPath = path.join(caseDirPath, 'case.json');
  const caseSha256Path = path.join(caseDirPath, 'case.sha256');
  let frozenCase = {} as ScenarioDefinition;
  let caseSha256 = '';
  if (fs.existsSync(caseJsonPath) && fs.existsSync(caseSha256Path)) {
    try {
      const caseBuf = fs.readFileSync(caseJsonPath);
      caseSha256 = fs.readFileSync(caseSha256Path, 'utf8').trim();
      if (sha256Buffer(caseBuf) !== caseSha256) {
        return { problem: `${relDiffPath}: case.json SHA-256 mismatch` };
      }
      frozenCase = JSON.parse(caseBuf.toString('utf8')) as ScenarioDefinition;
    } catch {
      return { problem: `${relDiffPath}: invalid case files` };
    }
  }

  const approvalEntry = workersMap[rebuiltBlob];
  if (!approvalEntry) {
    return {
      unreviewed: {
        id: `${runId}/${caseId}/a${attempt}`,
        sha256: rebuiltSha256
      }
    };
  }

  const receipt = readReceipt(path.join(caseDirPath, 'receipt.json'));
  const decision = (readJsonFile(path.join(caseDirPath, `decision-a${attempt}.json`)) || {}) as { verdict?: string; reasons?: string[] };
  const verification = readVerification(path.join(caseDirPath, `verification-a${attempt}.json`));
  const pullRequest = readPublish(path.join(caseDirPath, `publish-a${attempt}.json`));
  const analysis = readAnalysis(path.join(caseDirPath, `analysis-a${attempt}.json`));

  const workerInfo: LabWorkerInfo = {
    blob: rebuiltBlob,
    sha256: sha256String(rebuiltSource),
    source: rebuiltSource
  };

  const candidate: LabCandidate = {
    id: `${runId}/${caseId}/a${attempt}`,
    runId,
    caseId,
    attempt,
    scenario: frozenCase.id,
    frozenCase,
    caseSha256,
    title: receipt.title,
    baseRevision: receipt.originalRevision ?? '',
    candidateRevision: repairJson.candidateRevision ?? '',
    tirionSessionId: repairJson.tirion?.tirionSessionId ?? null,
    verdict: decision.verdict ?? '',
    reasons: decision.reasons ?? [],
    outcome: approvalEntry.outcome,
    review: approvalEntry.note ?? '',
    diffFile: `runs/${runId}/cases/${caseId}/candidate-a${attempt}.diff`,
    diffSha256: repairJson.diffSha256 ?? '',
    diff: diffContent,
    worker: workerInfo,
    receiptFile: `runs/${runId}/cases/${caseId}/receipt.json`,
    controlSeed: verification.controlSeed,
    recordedAt: verification.recordedAt,
    recorded: verification.recorded as any,
    pullRequest,
    analysis
  };

  return { candidate };
}

function sortCandidates(candidates: LabCandidate[]): void {
  candidates.sort((a, b) => {
    if (a.outcome === 'verified' && b.outcome !== 'verified') return -1;
    if (a.outcome !== 'verified' && b.outcome === 'verified') return 1;
    const timeA = a.recordedAt ?? '';
    const timeB = b.recordedAt ?? '';
    if (timeA !== timeB) return timeB.localeCompare(timeA);
    return a.id.localeCompare(b.id);
  });
}

/** Loads the experiment lab catalog from disk. */
export function loadCatalog(root: string): LabCatalog {
  const { original, mismatch, problems } = checkOriginal(root);
  if (mismatch) {
    return {
      original,
      candidates: [],
      unreviewed: [],
      problems,
      defaultCandidate: null
    };
  }

  const { workers: workersMap } = loadApprovals(root);
  const attempts = findAttempts(root);

  const candidates: LabCandidate[] = [];
  const unreviewed: LabUnreviewedWorker[] = [];

  for (const att of attempts) {
    const res = processAttempt(root, att, original, workersMap);
    if (res.problem) problems.push(res.problem);
    if (res.candidate) candidates.push(res.candidate);
    if (res.unreviewed) unreviewed.push(res.unreviewed);
  }

  unreviewed.sort((a, b) => a.id.localeCompare(b.id));
  sortCandidates(candidates);

  const firstVerifiedT03 = candidates.find(c => c.outcome === 'verified' && c.scenario === 'T03');
  const defaultCandidate = firstVerifiedT03 ? firstVerifiedT03.id : null;

  return {
    original,
    candidates,
    unreviewed,
    problems,
    defaultCandidate
  };
}

/** Writes the original and each distinct candidate worker once to dir, returning absolute paths. */
export function writeWorkers(catalog: LabCatalog, dir: string): LabWorkerFiles {
  fs.mkdirSync(dir, { recursive: true });
  const originalPath = path.join(dir, `${catalog.original.blob}.ts`);
  fs.writeFileSync(originalPath, catalog.original.source, 'utf8');

  const byBlob: Record<string, string> = {};
  const writtenBlobs = new Set<string>();

  for (const c of catalog.candidates) {
    if (!writtenBlobs.has(c.worker.blob)) {
      writtenBlobs.add(c.worker.blob);
      const candidatePath = path.join(dir, `${c.worker.blob}.ts`);
      fs.writeFileSync(candidatePath, c.worker.source, 'utf8');
      byBlob[c.worker.blob] = candidatePath;
    }
  }

  return {
    original: originalPath,
    byBlob
  };
}
