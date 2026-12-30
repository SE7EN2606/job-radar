import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLinkedinList, alreadyListed, isSalesRole } from '../scanner/linkedin.mjs';

const NOW = Date.parse('2026-12-30T12:00:00Z');
const LIST = `
Strategic Account Manager (Verified job)Strategic Account Manager 

Acme

Munich (Remote)

1 school alumni works here

Posted 23 hours ago23 hours ago

 · 

Be an early applicant

Renewals Manager - Remote (Verified job)Renewals Manager - Remote 
Beta
Germany (Remote)
Posted 2 days ago2 days ago

Renewals Manager - Remote (Verified job)Renewals Manager - Remote 
Beta
Estonia (Remote)
Posted 1 day ago1 day ago

French speaking Account ExecutiveFrench speaking Account Executive
[www.example.net](https://www.example.net)
France (Remote)
Easy Apply

Account Manager H/F (Verified job)Account Manager H/F 
Gamma
Paris
35K EUR/yr - 45K EUR/yr
Applied

We found more results related to your search that may not be exact matches, but could still be a great fit.
CommercialCommercial
Delta
Roissy-en-France
Posted 13 hours ago13 hours ago`;

test('reads titles, companies, places, dates and salaries, and merges countries', () => {
  const jobs = parseLinkedinList(LIST, { now: NOW });
  assert.deepEqual(jobs.map(j => [j.company, j.title, j.location]), [
    ['Acme', 'Strategic Account Manager', 'Munich (Remote)'],
    ['Beta', 'Renewals Manager - Remote', 'Germany (Remote); Estonia (Remote)'],
    ['www.example.net', 'French speaking Account Executive', 'France (Remote)'],
    ['Gamma', 'Account Manager H/F', 'Paris'],
    ['Delta', 'Commercial', 'Roissy-en-France']
  ]);
  assert.equal(jobs[0].datePosted, '2026-12-29T13:00:00.000Z');
  assert.equal(jobs[1].datePosted, '2026-12-29T12:00:00.000Z');
  assert.equal(jobs[3].salary, '35K EUR/yr - 45K EUR/yr');
  assert.deepEqual(jobs.map(j => j.applied), [false, false, false, true, false]);
});

test('also reads a title on two lines, a title once, and French cards', () => {
  const jobs = parseLinkedinList('Key Account Manager\nKey Account Manager with verification\nAcme\nTallinn (Hybrid)\n\nResponsable Grands Comptes\nBeta\nParis (À distance)\nil y a 3 jours', { now: NOW });
  assert.deepEqual(jobs.map(j => [j.title, j.company, j.location]), [['Key Account Manager', 'Acme', 'Tallinn (Hybrid)'], ['Responsable Grands Comptes', 'Beta', 'Paris (À distance)']]);
  assert.equal(jobs[1].datePosted, '2026-12-27T12:00:00.000Z');
});

test('ordinary text gives no jobs; a copied link gives the exact ad', () => {
  assert.deepEqual(parseLinkedinList('Hello,\nthanks for your message.\nSee you soon.'), []);
  assert.equal(parseLinkedinList(LIST, { links: [{ text: 'Strategic Account Manager', id: '4476333148' }] })[0].url, 'https://www.linkedin.com/jobs/view/4476333148');
  assert.match(parseLinkedinList(LIST)[0].url, /jobs\/search\/\?keywords=Strategic%20Account%20Manager%20Acme$/);
});

test('a known job is recognised, the same title in another country is not', () => {
  const have = [{ title: 'Major Account Manager', company: 'Acme Networks', location: 'Paris, France, Remote' }];
  const job = (location, company = 'Acme Networks') => ({ title: 'Major Account Manager', company, location });
  assert.ok(alreadyListed(job('France (Remote)'), have));
  assert.ok(alreadyListed(job('Paris (Remote)', 'Acme'), have));
  assert.equal(alreadyListed(job('Berlin (Remote)'), have), null);
  assert.equal(alreadyListed(job('Paris (Remote)', 'Other'), have), null);
});

test('sales and account roles only', () => {
  for (const t of ['Renewals Manager', 'Customer Success Manager', "Chargé d'affaires", 'Sales Leader, French Market']) assert.equal(isSalesRole(t), true, t);
  for (const t of ['Developer Relations Manager', 'Agent commercial indépendant', 'Closer expérimenté', 'AI Transformation Manager']) assert.equal(isSalesRole(t), false, t);
});
