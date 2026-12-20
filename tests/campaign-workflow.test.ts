import { describe, it, after } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import fs from 'node:fs';
import { createCampaignContext, INVESTIGABLE_SCENARIOS } from '../src/workflows/campaign-tools.js';
import { buildCampaign, campaignInput, mergeAgentNotes, SCENARIO_NOTES } from '../src/workflows/campaign.js';
import { RECEIVER_CONTRACT, REPAIR_RULES, WORKER_JOB } from '../src/repair/repair-task.js';

describe('Campaign Workflow', () => {
  const repoRoot = process.cwd();
  const runId = `test-run-${Date.now()}`;
  const ctx = createCampaignContext(repoRoot, runId);

  after(() => {
    try {
      if (fs.existsSync(ctx.runDir)) {
        fs.rmSync(ctx.runDir, { recursive: true, force: true });
      }
      if (fs.existsSync(ctx.publicDir)) {
        fs.rmSync(ctx.publicDir, { recursive: true, force: true });
      }
    } catch {}
  });

  it('has the 16 steps and 18 edges of the campaign graph', () => {
    const graph = buildCampaign(ctx).workflow.workflow;
    assert.deepStrictEqual(graph.nodes.map((n: any) => n.id), [
      'input', 'investigate', 'experiment', 'plan_repair', 'repair',
      'verify', 'analyze', 'repair_retry', 'verify_retry', 'analyze_retry',
      'latest', 'explain', 'record_explanation', 'explanation_unavailable', 'report', 'final'
    ]);
    const edges = graph.edges.map((e: any) => `${e.source}>${e.target}:${e.kind ?? 'next'}`);
    assert.deepStrictEqual(edges, [
      'input>investigate:next', 'investigate>experiment:next', 'experiment>plan_repair:branch', 'experiment>report:fallback',
      'plan_repair>repair:next', 'repair>verify:next', 'verify>analyze:next', 'analyze>repair_retry:branch',
      'analyze>latest:fallback', 'repair_retry>verify_retry:next', 'verify_retry>analyze_retry:next', 'analyze_retry>latest:next',
      'latest>explain:next', 'explain>record_explanation:next', 'explain>explanation_unavailable:error',
      'record_explanation>report:next', 'explanation_unavailable>report:next', 'report>final:next'
    ]);
    const condition = (target: string) => {
      const edge: any = graph.edges.find((e: any) => e.target === target && e.kind === 'branch');
      return edge?.condition ?? edge?.config?.condition;
    };
    assert.deepStrictEqual(condition('plan_repair'), { path: 'output.content.status', equals: 'BUG_CONFIRMED' });
    assert.deepStrictEqual(condition('repair_retry'), { path: 'output.content.retry', equals: true });
    const kinds = Object.fromEntries(graph.nodes.map((n: any) => [n.id, n.kind]));
    assert.deepStrictEqual(['investigate', 'plan_repair', 'explain'].map(id => kinds[id]), ['agent', 'agent', 'agent']);
  });

  // Supervisor-written: the repairer diagnosed T07 without seeing the receiver contract.
  it('the repairer reads the receiver contract with the facts', () => {
    const graph = buildCampaign(ctx).workflow.workflow;
    const plan = JSON.stringify(graph.nodes.find((n: any) => n.id === 'plan_repair'));
    assert.ok(plan.includes('Receiver contract:'), plan);
    assert.ok(plan.includes(JSON.stringify(RECEIVER_CONTRACT).slice(1, -1)), 'the same contract Tirion reads');
  });
  // Supervisor-written: on 20 Dec the repairer, which saw the contract but not the rules, suggested
  // the delivery id as the key; the rules forbid it.
  it('the repairer reads the rules too, and is told to follow them', () => {
    const { workflow, agents } = buildCampaign(ctx);
    const plan = JSON.stringify(workflow.workflow.nodes.find((n: any) => n.id === 'plan_repair'));
    assert.ok(plan.includes(JSON.stringify(`Rules: ${REPAIR_RULES}`).slice(1, -1)), 'the same rules Tirion reads');
    const repairer: any = agents.find((a: any) => /repairer/i.test(a.spec?.name ?? a.name ?? ''));
    const instructions = String(repairer?.spec?.instructions ?? repairer?.instructions ?? '');
    assert.match(instructions, /Follow the receiver contract and the rules/);
    // On 20 Dec the repairer named a job field that does not exist; it now reads the job's fields.
    assert.ok(plan.includes(JSON.stringify(`Job fields: ${WORKER_JOB}`).slice(1, -1)), 'the same job fields Tirion reads');
    assert.match(instructions, /only fields the job has/);
  });
  // Supervisor-written, fix A: an explanation that cannot run is recorded and the receipt is still
  // written from the saved decisions, so a refused key never fails a verified batch at its last step.
  it('routes a failed explanation to a recorded step before the receipt', () => {
    const graph: any = buildCampaign(ctx).workflow.workflow;
    const explain = graph.nodes.find((n: any) => n.id === 'explain');
    assert.strictEqual(typeof explain.onError, 'function');
    assert.ok(graph.nodes.some((n: any) => n.id === 'explanation_unavailable' && n.kind === 'tool'));
  });  it('agents have no tools and tools are idempotent', () => {
    const { agents, tools } = buildCampaign(ctx);
    for (const agent of agents) {
      assert.strictEqual(agent.tools.length, 0);
    }
    for (const tool of tools) {
      assert.strictEqual(tool.annotations?.idempotent, true);
    }
  });

  it('campaignInput with seed 1', () => {
    const input = campaignInput(ctx, { seed: 1 });
    assert.strictEqual(input.seed, 1);
    assert.strictEqual(input.allowed, INVESTIGABLE_SCENARIOS.join(','));
    assert.strictEqual(input.fallback, 'T02');
    assert.ok(input.workerSource.includes('COMMIT_REQUEST'));
    assert.ok(input.allowedText.includes('T02: '));
  });

  it('mergeAgentNotes sanitizes and truncates', () => {
    const caseId = 'T02-s1';
    const caseDir = path.join(ctx.runDir, 'cases', caseId);
    fs.mkdirSync(caseDir, { recursive: true });
    
    const longString = 'A'.repeat(5000);
    const controlString = 'hello\x00world\x07';
    
    mergeAgentNotes(ctx, caseId, { test: { long: longString, control: controlString } });
    
    const saved = JSON.parse(fs.readFileSync(path.join(caseDir, 'agent-notes.json'), 'utf8'));
    assert.strictEqual(saved.test.long.length, 1500);
    assert.strictEqual(saved.test.control, 'helloworld');
    
    mergeAgentNotes(ctx, caseId, { extra: 'key' });
    const saved2 = JSON.parse(fs.readFileSync(path.join(caseDir, 'agent-notes.json'), 'utf8'));
    assert.strictEqual(saved2.test.long.length, 1500);
    assert.strictEqual(saved2.extra, 'key');
  });
});
