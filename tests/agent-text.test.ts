import test from 'node:test';
import assert from 'node:assert';
import { stripCodeFence } from '../src/workflows/agent-text.js';

// Supervisor-written: SonarQube Cloud flagged the regular expressions that removed a code fence from
// an agent's reply (typescript:S8786, super-linear backtracking). The replacement must keep what
// the regexes did for every reply the crew has seen, and stay linear on hostile input.

test('a fenced reply loses its fence and its language tag', () => {
  assert.strictEqual(stripCodeFence('```json\n{"scenario":"T03","rationale":"r"}\n```'), '{"scenario":"T03","rationale":"r"}');
  assert.strictEqual(stripCodeFence('```JSON\n{"a":1}\n```'), '{"a":1}');
  assert.strictEqual(stripCodeFence('```\n{"a":1}\n```'), '{"a":1}');
  assert.strictEqual(stripCodeFence('  ```json {"a":1} ```  '), '{"a":1}');
  assert.strictEqual(stripCodeFence('```json\r\n{"a":1}\r\n```\r\n'), '{"a":1}');
});

test('a reply without a fence is only trimmed, and a lone fence is removed', () => {
  assert.strictEqual(stripCodeFence('{"a":1}'), '{"a":1}');
  assert.strictEqual(stripCodeFence('  normal \n'), 'normal');
  assert.strictEqual(stripCodeFence('```json\n{"a":1}'), '{"a":1}', 'an unterminated fence');
  assert.strictEqual(stripCodeFence('{"a":1}\n```'), '{"a":1}', 'a closing fence only');
  assert.strictEqual(stripCodeFence(''), '');
  assert.strictEqual(stripCodeFence('```'), '');
});

test('text that only mentions json is left alone', () => {
  assert.strictEqual(stripCodeFence('jsonish reply'), 'jsonish reply');
  assert.strictEqual(stripCodeFence('```jsonc\n{}\n```'), 'jsonc\n{}', 'only the json tag is a language tag');
});

test('hostile input is handled in linear time', () => {
  for (const hostile of ['```' + ' '.repeat(200_000) + 'x', '```json' + '\n'.repeat(200_000) + 'x', ' '.repeat(200_000) + '```x' + ' '.repeat(200_000)]) {
    const started = process.hrtime.bigint();
    stripCodeFence(hostile);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(ms < 200, `took ${ms.toFixed(1)} ms`);
  }
});
