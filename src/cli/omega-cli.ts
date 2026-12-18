import fs from 'node:fs';
import path from 'node:path';
import {
  createOmega,
  createProviderFromModel,
  agent,
  defineWorkflow,
  inputStep,
  agentStep,
  toolStep,
  outputStep,
  tool,
  AgentWorkflowRunner,
  AgentWorkflowStreamEvent,
  AgentWorkflowCheckpoint,
  JsonValue
} from '@future-agi/omega-core';
import { ReceiverLedger } from '../receiver/ledger.js';
import { DisposableQueue, runWorkerJob } from '../worker/invoice-worker.js';

function isValidId(id: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(id);
}

function createRunWorkerTool(runDir: string, runId: string) {
  return tool({
    name: 'run_worker_job',
    description: 'Runs worker job for normal or post-commit faulty scenario in unique run db',
    inputSchema: {
      selection: 'string'
    },
    execute: async (input: { selection?: string; scenario?: string }) => {
      let raw = input.selection || input.scenario || '';
      raw = raw.replace(/^```json\s*([\s\S]*?)\s*```$/m, '$1').replace(/^```\s*([\s\S]*?)\s*```$/m, '$1').trim();
      let scenario: 'normal' | 'post_commit';
      try {
        const parsed = JSON.parse(raw);
        if (parsed.scenario === 'normal' || parsed.scenario === 'post_commit') {
          scenario = parsed.scenario;
        } else if (raw === 'normal' || raw === 'post_commit') {
          scenario = raw as any;
        } else {
          throw new Error('Invalid scenario');
        }
      } catch {
        if (raw === 'normal' || raw === 'post_commit') {
          scenario = raw as any;
        } else {
          throw new Error('Strict parse failed: scenario must be normal or post_commit');
        }
      }

      const dbPath = path.join(runDir, `run_${Date.now()}_${Math.random().toString(36).slice(2)}.db`);
      const ledger = new ReceiverLedger(dbPath);
      const queue = new DisposableQueue();
      const logicalOpId = `op_${runId}_${scenario}`;

      let barrierCount = 0;
      let details: any = {};

      if (scenario === 'normal') {
        queue.enqueue({
          id: `job_${runId}_1`,
          operationId: logicalOpId,
          amount: 15000,
          attempt: 1
        });
        const job = queue.dequeue()!;
        await runWorkerJob(job, ledger, false, () => {
          barrierCount++;
          ledger.recordBarrier('normal_barrier_reached');
        });
        const invoiceCount = ledger.getInvoiceCount();
        const invoices = ledger.getInvoices();
        details = {
          scenario,
          invoiceCount,
          invoices,
          barrierCount,
          verdict: invoiceCount === 1 && invoices[0].operation_id === logicalOpId ? 'NO_FAILURE_OBSERVED' : 'INCONCLUSIVE'
        };
      } else {
        queue.enqueue({
          id: `job_faulty_${runId}_1`,
          operationId: logicalOpId,
          amount: 20000,
          attempt: 1
        });
        const job1 = queue.dequeue()!;
        let crashed = false;
        try {
          await runWorkerJob(job1, ledger, true, () => {
            barrierCount++;
            ledger.recordBarrier('confirmed_barrier_attempt_1');
          });
        } catch (err: any) {
          if (err.message === 'WORKER_CRASH_POST_COMMIT') {
            crashed = true;
          }
        }

        const invoiceCountBeforeRedelivery = ledger.getInvoiceCount();
        if (!crashed || invoiceCountBeforeRedelivery !== 1) {
          throw new Error(`Pre-redelivery validation failed: crashed=${crashed}, count=${invoiceCountBeforeRedelivery}`);
        }

        queue.enqueue({
          id: `job_faulty_${runId}_2`,
          operationId: logicalOpId,
          amount: 20000,
          attempt: 2
        });
        const job2 = queue.dequeue()!;
        await runWorkerJob(job2, ledger, false, () => {
          barrierCount++;
          ledger.recordBarrier('confirmed_barrier_attempt_2');
        });

        const invoiceCountFinal = ledger.getInvoiceCount();
        const invoices = ledger.getInvoices();
        const validCounts = invoiceCountFinal === 2;
        const validOp = invoices.every(inv => inv.operation_id === logicalOpId);

        details = {
          scenario,
          crashed,
          invoiceCount: invoiceCountFinal,
          invoices,
          barrierCount,
          verdict: crashed && invoiceCountFinal === 2 && validOp ? 'BUG_CONFIRMED' : 'INCONCLUSIVE'
        };
      }

      ledger.close();
      return details;
    }
  });
}

const investigator = agent({
  name: 'Investigator',
  instructions: 'Analyze retry risk and select scenario (normal or post_commit) based on why losing an acknowledgement can cause duplicate actions, returning JSON with scenario and useful reasoning.',
  model: 'google:gemini-3.5-flash-lite',
  tools: []
});

const verifier = agent({
  name: 'Verifier',
  instructions: 'Inspect experiment content and investigator rationale, output concise deterministic report and verdict. BUG_CONFIRMED means the sample is faulty, no repair attempted, never claim duplicate-free/reconciliation; reproduce exact counts and verdict, treat any ambiguity as INCONCLUSIVE, do not override deterministic verdict.',
  model: 'google:gemini-3.5-flash-lite',
  tools: []
});

function makeWorkflow(myTool: ReturnType<typeof createRunWorkerTool>) {
  return defineWorkflow({
    name: 'Invoice workflow',
    steps: [
      inputStep(),
      agentStep('investigate', investigator, {
        input: 'Given {{input.scenario}}, analyze why losing an acknowledgement can cause duplicate actions during retries and return JSON {"scenario": "{{input.scenario}}", "rationale": "<useful reasoning>"}.'
      }),
      toolStep('experiment', myTool, {
        arguments: {
          selection: '{{nodes.investigate.content}}'
        }
      }),
      agentStep('verify', verifier, {
        input: 'Inspect {{nodes.experiment.content}}; investigator {{nodes.investigate.content}}'
      }),
      outputStep('final', {
        inputFrom: 'nodes.verify.content'
      })
    ]
  });
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  const runId = args[1];

  if (!runId || !isValidId(runId)) {
    console.error('Error: Invalid or missing run id.');
    process.exit(1);
  }

  const runDir = path.resolve(`.private/omega-run/${runId}`);
  const checkpointPath = path.join(runDir, 'checkpoint.json');
  const eventsLogPath = path.join(runDir, 'events.log');

  if (command === 'smoke' && fs.existsSync(runDir)) {
    console.error('Error: Run directory already exists. Refusing new smoke.');
    process.exit(1);
  }

  if (!fs.existsSync(runDir)) {
    fs.mkdirSync(runDir, { recursive: true });
  }

  const myTool = createRunWorkerTool(runDir, runId);
  const workflow = makeWorkflow(myTool);

  const model = 'google:gemini-3.5-flash-lite';
  const app = createOmega({
    providers: [createProviderFromModel(model)],
    tools: [myTool]
  });

  const appendEvent = (kind: string, data: any) => {
    const timestamp = new Date().toISOString();
    const sanitized = { timestamp, kind, ...data };
    fs.appendFileSync(eventsLogPath, JSON.stringify(sanitized) + '\n');
  };

  const saveCheckpointAtomic = (checkpointData: AgentWorkflowCheckpoint) => {
    const tempPath = checkpointPath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tempPath, JSON.stringify(checkpointData, null, 2));
    fs.renameSync(tempPath, checkpointPath);
  };

  const onEvent = (event: AgentWorkflowStreamEvent) => {
    if (!event) return;
    appendEvent(event.kind, {
      workflowRunId: event.workflowRunId || runId,
      nodeId: (event as any).nodeId,
      status: (event as any).status
    });
    if (event.kind === 'workflow.checkpointed' && event.checkpoint) {
      saveCheckpointAtomic(event.checkpoint);
    }
  };

  const runner = new AgentWorkflowRunner({
    runtime: app.runtime,
    agents: [investigator.spec, verifier.spec],
    onEvent
  });

  if (command === 'smoke') {
    console.log(`Starting Omega smoke run ${runId}...`);
    const runResult = await runner.run(workflow.workflow, {
      input: { scenario: 'post_commit' }
    });
    const success = runResult.status === 'succeeded';
    console.log(`Compact Status: runId=${runId} status=${success ? 'WORKFLOW_COMPLETED' : 'WORKFLOW_FAILED'}`);
    if (!success) {
      process.exit(1);
    }
  } else if (command === 'resume') {
    if (!fs.existsSync(checkpointPath)) {
      console.error('Error: No checkpoint found to resume.');
      process.exit(1);
    }

    const checkpoint = JSON.parse(fs.readFileSync(checkpointPath, 'utf8')) as AgentWorkflowCheckpoint;
    if (checkpoint.phase === 'finished' || (checkpoint as any).status === 'completed') {
      console.error('Error: Checkpoint is already finished. Refusing resume.');
      process.exit(1);
    }

    console.log(`Resuming Omega run ${runId} from checkpoint...`);
    const runResult = await runner.resume(
      workflow.workflow,
      { input: checkpoint.state.input as JsonValue },
      { checkpoint }
    );
    const success = runResult.status === 'succeeded';
    console.log(`Compact Status: runId=${runId} resumeStatus=${success ? 'WORKFLOW_COMPLETED' : 'WORKFLOW_FAILED'}`);
    if (!success) {
      process.exit(1);
    }
  } else {
    console.error('Unknown command. Use smoke or resume.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Omega CLI error:', err);
  process.exit(1);
});
