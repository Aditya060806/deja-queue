import { SiteData, SiteCase, SiteRun, Ledger } from './data.js';
import { esc } from './html.js';

export interface WorkflowNode { key: string; label: string; role: string; steps: string[] }

export const WORKFLOW_NODES: ReadonlyArray<WorkflowNode> = [
  { key: 'scheduler', label: 'Omega scheduler', role: 'Plans every 20-minute slot of a shift from saved files and starts one checkpointed Omega workflow per batch.', steps: ['input'] },
  { key: 'investigator', label: 'Investigator', role: 'An Omega agent picks the next untested crash experiment and records why. An invalid choice falls back to an allowed one.', steps: ['investigate'] },
  { key: 'reproduce', label: 'Reproduce failure', role: 'The harness runs the experiment twice on the original worker and reads the receiver\'s ledger after every delivery.', steps: ['experiment'] },
  { key: 'freeze', label: 'Freeze evidence', role: 'The case definition and its SHA-256 hash are saved before any repair, so no later step can change what is being judged.', steps: ['experiment'] },
  { key: 'repairer', label: 'Repairer', role: 'An Omega agent turns the recorded facts into a brief for Tirion. It may not suggest changing tests, the receiver or the harness.', steps: ['plan_repair'] },
  { key: 'tirion', label: 'Tirion', role: 'Sonar\'s coding agent edits only the worker, in an isolated git checkout, with a request budget. A rejected first attempt gets one revision.', steps: ['repair', 'repair_retry'] },
  { key: 'verifier', label: 'Independent verifier', role: 'Trusted code, not a model, replays the frozen case and seven controls on both workers and runs the candidate\'s own typecheck and tests.', steps: ['verify', 'verify_retry'] },
  { key: 'sonarqube', label: 'SonarQube Cloud', role: 'A verified candidate becomes a draft pull request, and its verdict waits for the quality gate on that exact commit.', steps: ['analyze', 'analyze_retry'] },
  { key: 'receipt', label: 'Repair receipt', role: 'The verifier agent explains the decided verdict, and the receipt records every attempt for a person to review. Nothing is merged.', steps: ['latest', 'explain', 'record_explanation', 'explanation_unavailable', 'report', 'final'] }
];

export function metric(key: string, value: string, label: string, note?: string): string {
  return `<li class="metric"><span class="metric-value num" data-metric="${esc(key)}">${esc(value)}</span><span class="metric-label">${esc(label)}</span>${note ? `<span class="metric-note">${esc(note)}</span>` : ''}</li>`;
}

export function cmd(command: string): string {
  return `<div class="cmd"><code>${esc(command)}</code><button type="button" class="btn btn-ghost" data-copy="${esc(command)}">Copy</button></div>`;
}

export function featuredCase(data: SiteData): SiteCase | null {
  if (!data.featured) return null;
  return data.cases.find(c => c.runId === data.featured!.runId && c.caseId === data.featured!.caseId) ?? null;
}

export function qualifyingRun(data: SiteData): SiteRun | null {
  const shifts = data.runs.filter(r => r.kind === 'shift' && (r.model?.timeline.elapsedMinutes ?? 0) >= 360);
  return shifts.length > 0 ? shifts[shifts.length - 1] : null;
}

export function latestShift(data: SiteData): SiteRun | null {
  return data.runs.find(r => r.kind === 'shift') ?? null;
}

export function caseLedger(kase: SiteCase): Ledger | null {
  return kase.regression?.original ?? kase.original;
}
