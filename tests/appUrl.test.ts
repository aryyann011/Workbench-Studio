import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getAppBaseUrl, getShareUrl } from '../lib/appUrl';

const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
const originalVercelUrl = process.env.VERCEL_URL;

function setEnv(appUrl: string | undefined, vercelUrl: string | undefined) {
  if (appUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = appUrl;
  if (vercelUrl === undefined) delete process.env.VERCEL_URL;
  else process.env.VERCEL_URL = vercelUrl;
}

afterEach(() => {
  setEnv(originalAppUrl, originalVercelUrl);
});

test('adds https scheme to bare production domains', () => {
  setEnv('workbench-studio.vercel.app', undefined);
  assert.equal(getAppBaseUrl(), 'https://workbench-studio.vercel.app');
});

test('keeps explicit schemes and strips trailing slashes', () => {
  setEnv('https://example.com/', undefined);
  assert.equal(getAppBaseUrl(), 'https://example.com');

  setEnv('http://localhost:3000/', undefined);
  assert.equal(getAppBaseUrl(), 'http://localhost:3000');
});

test('uses http for localhost without a scheme', () => {
  setEnv('localhost:3000', undefined);
  assert.equal(getAppBaseUrl(), 'http://localhost:3000');
});

test('falls back to VERCEL_URL then localhost', () => {
  setEnv(undefined, 'preview.vercel.app');
  assert.equal(getAppBaseUrl(), 'https://preview.vercel.app');

  setEnv(undefined, undefined);
  assert.equal(getAppBaseUrl(), 'http://localhost:3000');
});

test('getShareUrl builds share links', () => {
  setEnv('https://example.com/', undefined);
  assert.equal(getShareUrl('abc123'), 'https://example.com/share/abc123');
});
