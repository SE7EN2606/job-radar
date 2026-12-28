#!/usr/bin/env node
/**
 * Add job-ad text to Career Ops leads so the dashboard can check hybrid
 * rules, languages, countries and requirement gaps.
 *
 * Career Ops' scan only keeps title/company/location. This step reads each
 * posting once with Career Ops' own read-only tools, pinned in the workflow:
 *   1. fetch-jd.mjs        – the ATS's public JSON API (Greenhouse, Lever, Ashby…)
 *   2. browser-extract.mjs – headless, read-only render of the posting page
 * Text is cached in data/careerops-jobs.json and never fetched twice; a
 * failure is recorded and retried after a few days. Nothing is invented: a
 * job with no text simply stays "not checked" in the dashboard.
 *
 * Usage: node careerops/enrich-descriptions.mjs [data/careerops-jobs.json]
 * Env:   CAREER_OPS_DIR (engine checkout), ENRICH_MAX (default 150),
 *        ENRICH_BUDGET_MS (default 600000), ENRICH_CONCURRENCY (default 3),
 *        ENRICH_EXTRACTOR (test hook: a script taking <url>, printing text)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const DESCRIPTION_CAP = 9500;
const RETRY_AFTER_MS = 3 * 86400000;
const MAX_ATTEMPTS = 3;

function run(cmd, args, timeoutMs, env) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, ...env } }, (err, stdout) => {
      resolve(err ? '' : String(stdout || ''));
    });
  });
}

/** Default extractor: Career Ops API reader first, then its headless page reader. */
export function careerOpsExtractor(dir) {
  return async url => {
    const api = await run(process.execPath, [path.join(dir, 'fetch-jd.mjs'), url], 25000);
    if (api.trim().length >= 200) return api;
    const out = await run(process.execPath, [path.join(dir, 'browser-extract.mjs'), url, '--mode', 'jd', '--max-chars', String(DESCRIPTION_CAP)], 45000);
    try {
      const data = JSON.parse(out);
      return typeof data.text === 'string' ? data.text : '';
    } catch { return ''; }
  };
}

function scriptExtractor(script) {
  return async url => run(process.execPath, [script, url], 20000);
}

export function needsDescription(job, now) {
  if (job.description && job.description.length >= 200) return false;
  const attempts = Number(job.descriptionAttempts) || 0;
  if (attempts >= MAX_ATTEMPTS) return false;
  const last = Date.parse(job.descriptionCheckedAt || '');
  return !Number.isFinite(last) || now - last > RETRY_AFTER_MS;
}

const isRemote = job => Number(/remote|home[- ]based|anywhere|worldwide|europe|emea|t[eé]l[eé]travail/i.test(job.location || ''));

export async function enrich(jobs, { extract, max = 150, budgetMs = 600000, concurrency = 3, now = Date.now() } = {}) {
  const queue = jobs
    .filter(j => needsDescription(j, now))
    // Remote roles first: they are the ones shown by default, so they need checks most.
    .sort((a, b) => isRemote(b) - isRemote(a) || (Date.parse(b.datePosted || b.firstSeenAt || '') || 0) - (Date.parse(a.datePosted || a.firstSeenAt || '') || 0))
    .slice(0, max);
  const started = Date.now();
  let ok = 0, failed = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (queue.length && Date.now() - started < budgetMs) {
      const job = queue.shift();
      const url = job.applyUrl || job.sourceUrl;
      let text = '';
      try { if (/^https:\/\//i.test(url)) text = String(await extract(url) || '').trim(); } catch { text = ''; }
      job.descriptionCheckedAt = new Date(now).toISOString();
      if (text.length >= 200) {
        job.description = text.slice(0, DESCRIPTION_CAP);
        job.descriptionStatus = 'fetched';
        delete job.descriptionAttempts;
        ok++;
      } else {
        job.descriptionAttempts = (Number(job.descriptionAttempts) || 0) + 1;
        job.descriptionStatus = 'unavailable';
        failed++;
      }
    }
  });
  await Promise.all(workers);
  return { ok, failed, remaining: jobs.filter(j => needsDescription(j, now)).length };
}

async function main() {
  const file = process.argv[2] || 'data/careerops-jobs.json';
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const jobs = Array.isArray(data.jobs) ? data.jobs : [];
  const extract = process.env.ENRICH_EXTRACTOR
    ? scriptExtractor(process.env.ENRICH_EXTRACTOR)
    : careerOpsExtractor(process.env.CAREER_OPS_DIR || '/tmp/career-ops');
  const result = await enrich(jobs, {
    extract,
    max: Number(process.env.ENRICH_MAX) || 150,
    budgetMs: Number(process.env.ENRICH_BUDGET_MS) || 600000,
    concurrency: Number(process.env.ENRICH_CONCURRENCY) || 3
  });
  data.descriptions = { withText: jobs.filter(j => j.description && j.description.length >= 200).length, total: jobs.length, checkedAt: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`Descriptions: ${result.ok} fetched, ${result.failed} unavailable, ${result.remaining} still to read. ${data.descriptions.withText}/${jobs.length} jobs have text.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(e); process.exitCode = 1; });
}
