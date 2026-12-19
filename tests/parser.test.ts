import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCode } from '../lib/parser';

test('parses nodes and edges with lowercased ids', () => {
  const { nodes, edges } = parseCode('[API] -> [DB]');
  assert.deepEqual(nodes.map(n => n.id), ['api', 'db']);
  assert.equal(edges.length, 1);
  assert.equal(edges[0].source, 'api');
  assert.equal(edges[0].target, 'db');
});

test('trims labels and ignores empty/whitespace labels', () => {
  const { nodes, edges } = parseCode('[  API  ] -> []\n[   ]\n[DB]');
  assert.deepEqual(nodes.map(n => n.data.label), ['API', 'DB']);
  assert.equal(edges.length, 0);
});

test('gives unique ids to case-colliding labels while resolving exact labels first', () => {
  const { nodes, edges } = parseCode('[Cache] -> [cache]');
  assert.equal(nodes.length, 2);
  assert.notEqual(nodes[0].id, nodes[1].id);
  assert.equal(nodes[0].id, 'cache');
  assert.equal(nodes[0].data.label, 'Cache');
  assert.equal(nodes[1].id, 'cache-2');
  assert.equal(nodes[1].data.label, 'cache');
  assert.equal(edges[0].source, 'cache');
  assert.equal(edges[0].target, 'cache-2');
});

test('reuses the same node for identical labels', () => {
  const { nodes, edges } = parseCode('[API] -> [DB]\n[API] -> [Cache]');
  assert.deepEqual(nodes.map(n => n.id), ['api', 'db', 'cache']);
  assert.equal(edges.length, 2);
  assert.equal(edges[1].source, 'api');
});

test('skips self-loop edges', () => {
  const { nodes, edges } = parseCode('[A] -> [A]');
  assert.equal(nodes.length, 1);
  assert.equal(edges.length, 0);
});

test('rejects node inside itself', () => {
  const { nodes } = parseCode('[A] inside [A]');
  assert.equal(nodes.length, 1);
  assert.notEqual(nodes[0].type, 'group');
  assert.equal(nodes[0].parentId, undefined);
});

test('rejects cyclic inside relations', () => {
  const { nodes } = parseCode('[A] inside [B]\n[B] inside [A]');
  const a = nodes.find(n => n.id === 'a');
  const b = nodes.find(n => n.id === 'b');
  assert.ok(a && b);
  assert.equal(a.parentId, 'b');
  assert.notEqual(b.parentId, 'a');
});

test('places parents before children in output order', () => {
  const { nodes } = parseCode('[Child] inside [Parent]');
  const parentIndex = nodes.findIndex(n => n.id === 'parent');
  const childIndex = nodes.findIndex(n => n.id === 'child');
  assert.ok(parentIndex >= 0 && childIndex >= 0);
  assert.ok(parentIndex < childIndex);
});

test('sizes groups dynamically based on direct child count', () => {
  const lines = ['[Solo] inside [One]'];
  for (let i = 1; i <= 6; i++) {
    lines.push(`[Child${i}] inside [Big]`);
  }
  const { nodes } = parseCode(lines.join('\n'));

  const one = nodes.find(n => n.id === 'one');
  const big = nodes.find(n => n.id === 'big');
  assert.ok(one && big);

  const oneWidth = Number((one.style as { width?: number })?.width);
  const bigWidth = Number((big.style as { width?: number })?.width);
  const bigHeight = Number((big.style as { height?: number })?.height);

  assert.ok(oneWidth >= 500);
  assert.ok(bigWidth > 400);
  assert.ok(bigHeight > 400);
});
