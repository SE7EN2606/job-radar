import test from 'node:test';
import assert from 'node:assert/strict';
import { enrich, needsDescription } from '../careerops/enrich-descriptions.mjs';

const long = 'This is a fully remote role across Europe. Fluency in French and English is required. '.repeat(4);

test('fetches missing descriptions newest first and records failures', async () => {
  const jobs = [
    { applyUrl: 'https://example.com/old', datePosted: '2026-11-01' },
    { applyUrl: 'https://example.com/new', datePosted: '2026-11-19' },
    { applyUrl: 'https://example.com/fail', datePosted: '2026-11-10' },
    { applyUrl: 'https://example.com/done', description: long }
  ];
  const seen = [];
  const extract = async url => { seen.push(url); return url.endsWith('fail') ? 'Loading…' : long; };
  const r = await enrich(jobs, { extract, concurrency: 1, now: Date.parse('2026-11-20T08:00:00Z') });
  assert.deepEqual(seen, ['https://example.com/new', 'https://example.com/fail', 'https://example.com/old']);
  assert.equal(r.ok, 2);
  assert.equal(r.failed, 1);
  assert.equal(jobs[1].descriptionStatus, 'fetched');
  assert.equal(jobs[2].descriptionStatus, 'unavailable');
  assert.equal(jobs[2].descriptionAttempts, 1);
});

test('a failed read is retried after three days, at most three times', () => {
  const now = Date.parse('2026-11-20T08:00:00Z');
  assert.equal(needsDescription({ descriptionAttempts: 1, descriptionCheckedAt: '2026-11-19T08:00:00Z' }, now), false);
  assert.equal(needsDescription({ descriptionAttempts: 1, descriptionCheckedAt: '2026-11-15T08:00:00Z' }, now), true);
  assert.equal(needsDescription({ descriptionAttempts: 3, descriptionCheckedAt: '2026-11-01T08:00:00Z' }, now), false);
});

test('remote roles are read before office roles', async () => {
  const jobs = [
    { applyUrl: 'https://example.com/office', location: 'Paris, France', datePosted: '2026-11-19' },
    { applyUrl: 'https://example.com/remote', location: 'Paris, France, Remote', datePosted: '2026-11-01' }
  ];
  const seen = [];
  await enrich(jobs, { extract: async url => { seen.push(url); return long; }, concurrency: 1 });
  assert.deepEqual(seen, ['https://example.com/remote', 'https://example.com/office']);
});

test('respects the per-run cap', async () => {
  const jobs = Array.from({ length: 5 }, (_, i) => ({ applyUrl: 'https://example.com/' + i }));
  const r = await enrich(jobs, { extract: async () => long, max: 2, concurrency: 1 });
  assert.equal(r.ok, 2);
  assert.equal(r.remaining, 3);
});
