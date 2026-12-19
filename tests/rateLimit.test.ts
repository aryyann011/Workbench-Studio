import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit, resetRateLimits, getClientIp } from '../lib/rateLimit';

beforeEach(() => {
  resetRateLimits();
});

test('allows requests up to the limit then blocks', () => {
  const first = rateLimit('user:1', 2, 1000);
  assert.equal(first.success, true);
  assert.equal(first.remaining, 1);

  const second = rateLimit('user:1', 2, 1000);
  assert.equal(second.success, true);
  assert.equal(second.remaining, 0);

  const third = rateLimit('user:1', 2, 1000);
  assert.equal(third.success, false);
  assert.equal(third.remaining, 0);
  assert.ok(third.retryAfterSeconds >= 1);
});

test('tracks separate keys independently', () => {
  rateLimit('a', 1, 1000);
  assert.equal(rateLimit('a', 1, 1000).success, false);
  assert.equal(rateLimit('b', 1, 1000).success, true);
});

test('resets after the window expires', async () => {
  assert.equal(rateLimit('user:2', 1, 30).success, true);
  assert.equal(rateLimit('user:2', 1, 30).success, false);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(rateLimit('user:2', 1, 30).success, true);
});

test('getClientIp parses proxy headers', () => {
  const forwarded = new Request('http://example.test', {
    headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
  });
  assert.equal(getClientIp(forwarded), '203.0.113.5');

  const realIp = new Request('http://example.test', {
    headers: { 'x-real-ip': '198.51.100.7' },
  });
  assert.equal(getClientIp(realIp), '198.51.100.7');

  const none = new Request('http://example.test');
  assert.equal(getClientIp(none), 'unknown');
});
