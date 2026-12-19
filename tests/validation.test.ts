import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS,
  validatePrompt,
  validateEnrichLabel,
  validateFeedback,
  validateWorkspacePayload,
} from '../lib/validation';

test('validatePrompt trims valid input and rejects empty/oversize/non-string', () => {
  assert.deepEqual(validatePrompt('  hello  '), { ok: true, value: 'hello' });
  assert.equal(validatePrompt('').ok, false);
  assert.equal(validatePrompt('   ').ok, false);
  assert.equal(validatePrompt(42).ok, false);
  assert.equal(validatePrompt('a'.repeat(LIMITS.promptChars + 1)).ok, false);
  assert.equal(validatePrompt('a'.repeat(LIMITS.promptChars)).ok, true);
});

test('validateEnrichLabel enforces length and non-empty', () => {
  assert.deepEqual(validateEnrichLabel(' API '), { ok: true, value: 'API' });
  assert.equal(validateEnrichLabel('').ok, false);
  assert.equal(validateEnrichLabel('x'.repeat(LIMITS.enrichLabelChars + 1)).ok, false);
});

test('validateFeedback validates message, email and rating', () => {
  const ok = validateFeedback({ message: ' Great! ', email: ' a@b.co ', rating: '4' });
  assert.deepEqual(ok, { ok: true, value: { message: 'Great!', email: 'a@b.co', rating: 4 } });

  const minimal = validateFeedback({ message: 'Hello' });
  assert.deepEqual(minimal, { ok: true, value: { message: 'Hello', email: null, rating: null } });

  assert.equal(validateFeedback(null).ok, false);
  assert.equal(validateFeedback({ message: '   ' }).ok, false);
  assert.equal(validateFeedback({ message: 'x'.repeat(LIMITS.feedbackMessageChars + 1) }).ok, false);
  assert.equal(validateFeedback({ message: 'hi', email: 'not-an-email' }).ok, false);
  assert.equal(validateFeedback({ message: 'hi', rating: 6 }).ok, false);
  assert.equal(validateFeedback({ message: 'hi', rating: 2.5 }).ok, false);
  assert.equal(validateFeedback({ message: 'hi', rating: 0 }).ok, true);
});

test('validateWorkspacePayload validates code, arrays and limits', () => {
  const valid = validateWorkspacePayload({
    code: 'graph',
    nodes: [{ id: 'a' }],
    edges: [{ id: 'e' }],
  });
  assert.equal(valid.ok, true);

  assert.equal(validateWorkspacePayload({ code: '   ', nodes: [], edges: [] }).ok, false);
  assert.equal(
    validateWorkspacePayload({ code: 'x'.repeat(LIMITS.codeChars + 1), nodes: [], edges: [] }).ok,
    false
  );
  assert.equal(validateWorkspacePayload({ code: 'x', nodes: 'nope', edges: [] }).ok, false);
  assert.equal(validateWorkspacePayload({ code: 'x', nodes: ['str'], edges: [] }).ok, false);
  assert.equal(
    validateWorkspacePayload({
      code: 'x',
      nodes: Array.from({ length: LIMITS.graphNodes + 1 }, () => ({})),
      edges: [],
    }).ok,
    false
  );
  assert.equal(
    validateWorkspacePayload({
      code: 'x',
      nodes: [],
      edges: Array.from({ length: LIMITS.graphEdges + 1 }, () => ({})),
    }).ok,
    false
  );
  assert.equal(
    validateWorkspacePayload({
      code: 'x',
      nodes: [{ blob: 'a'.repeat(LIMITS.graphJsonChars + 1) }],
      edges: [],
    }).ok,
    false
  );
});
