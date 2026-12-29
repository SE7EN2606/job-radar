import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeJob, evaluateJob } from '../scanner/requirements.mjs';
import { inAcceptedPlace, hiddenReason, matchScore, freshness, withoutDashes, applicationBrief, followUp } from '../scanner/matching.mjs';

const FILL = '\nAbout the company: we build software for customers across many markets and help teams work better every single day with great tools. Our product is used by thousands of businesses and we keep improving it.';
const PROFILE = {
  languages: 'French: native; English: fluent; German: elementary', onsiteCities: 'Tallinn', remoteCountries: 'Estonia; EU',
  locations: 'France; Estonia; Sweden; Switzerland; northern Italy; Prague; Slovenia; Warsaw; Portugal',
  yearsExperience: '10', preferredIndustries: 'E-commerce; Insurance'
};
const ALL = { work: true, language: true, country: true, industry: true, gaps: false, relationship: false };
const check = (location, text, ticks) => {
  const job = { title: 'Account Manager', company: 'Acme', location, description: text ? text + FILL : '' };
  const result = evaluateJob(job, analyzeJob(job), PROFILE);
  return ticks ? hiddenReason(job, result, { ...ALL, ...ticks }, PROFILE) : { job, result, analysis: analyzeJob(job) };
};

test('accepted places match cities, countries and regions, not lookalikes', () => {
  for (const loc of ['Paris', 'Lyon, France', 'Zürich, Switzerland', 'Milan, Italy', 'Praha', 'Lisbon']) assert.equal(inAcceptedPlace(loc, PROFILE), true, loc);
  for (const loc of ['Berlin, Germany', 'Rome, Italy', 'Portofino', 'London', '']) assert.equal(inAcceptedPlace(loc, PROFILE), false, loc);
});

test('the move tick adds office roles only where the candidate would move', () => {
  const office = 'Hybrid role with 3 days per week in the office.';
  assert.equal(check('Paris, France', office, {}), 'work');
  assert.equal(check('Paris, France', office, { move: true }), '');
  assert.equal(check('Berlin, Germany', office, { move: true }), 'work');
  assert.equal(check('Paris, France', office + ' Fluent German is required.', { move: true }), 'language');
});

test('unclear jobs stay visible unless confirmation is ticked', () => {
  assert.equal(check('Remote - Europe', '', {}), '');
  assert.equal(check('Remote - Europe', '', { confirmed: true }), 'language');
  assert.equal(check('Remote, France', 'This is a fully remote role.', {}), '');
  assert.equal(check('Remote, France', 'This is a fully remote role.', { confirmed: true }), 'country');
  assert.equal(check('Remote - Europe', 'This is a fully remote role.', { confirmed: true }), '');
});

test('score explains itself and a hard fail stays low', () => {
  const good = check('Remote - Europe', 'Fully remote. Own renewals, retention and upsell for existing customers in ecommerce, retail and omnichannel. Fluent French required.');
  const s = matchScore(70, good.analysis, good.result, PROFILE);
  assert.equal(s.score, 90);
  assert.deepEqual(s.reasons.map(r => r.points), [8, 6, 6]);
  const bad = check('London, United Kingdom', 'Hybrid, 3 days per week in our London office. Own renewals, retention and upsell.');
  assert.ok(matchScore(95, bad.analysis, bad.result, PROFILE).score <= 40);
});

test('an unread ad never claims what the role involves', () => {
  const { analysis, result } = check('Remote - Europe', '');
  const reasons = matchScore(70, analysis, result, PROFILE).reasons.map(r => r.text);
  assert.deepEqual(reasons, ['Account management title', 'Job ad not read yet']);
});

test('ticks combine: moving and confirmation work together', () => {
  const office = 'Hybrid role with 3 days per week in the office. Fluent English is required.';
  assert.equal(check('Paris, France', office, { move: true, confirmed: true }), '');
  assert.equal(check('Berlin, Germany', office, { move: true, confirmed: true }), 'work');
});

test('stale scans are reported', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  assert.equal(freshness('2026-12-29T06:00:00Z', now).state, 'fresh');
  assert.equal(freshness('2026-12-25T06:00:00Z', now).state, 'stale');
  assert.equal(freshness('', now).state, 'unknown');
});

test('text to send has no dashes but keeps hyphenated words', () => {
  assert.equal(withoutDashes('€60k–€120k ACV — long-term growth - Europe'), '€60k to €120k ACV, long-term growth, Europe');
  assert.equal(withoutDashes('2019 – 2022'), '2019 to 2022');
});

test('brief carries the ad, the CV, gaps and the no-invention rule', () => {
  const { job, result } = check('Remote - Europe', 'Fully remote. You have experience managing a team of people. Experience with MEDDICC is required.');
  const brief = applicationBrief(job, result, 'MY REAL CV', job.description);
  for (const part of ['MY REAL CV', 'Never invent', 'MEDDICC', 'Fully remote', 'Account Manager at Acme']) assert.ok(brief.includes(part), part);
  assert.ok(!/[–—]/.test(brief));
});

test('follow up is due once, a week after applying', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  assert.equal(followUp({ appliedAt: '2026-12-20T12:00:00Z' }, now).due, true);
  assert.equal(followUp({ appliedAt: '2026-12-26T12:00:00Z' }, now).due, false);
  assert.equal(followUp({ appliedAt: '2026-12-10T12:00:00Z', followedUpAt: '2026-12-18' }, now).due, false);
});
