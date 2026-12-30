import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeJob, evaluateJob, parseLanguages, badges, plainText } from '../scanner/requirements.mjs';

// Filler keeps descriptions above the 200-character "has a description" floor.
const FILL = '\nAbout the company: we build software for customers across many markets and help teams work better every single day with great tools. Our product is used by thousands of businesses and we keep improving it.';
const job = (description, extra = {}) => ({ title: 'Account Manager', location: 'Remote - Europe', description: description + FILL, ...extra });
const PROFILE = {
  languages: 'French: native; English: fluent; German: elementary',
  onsiteCities: 'Tallinn', remoteCountries: 'Estonia; EU',
  yearsExperience: '10', managedPeople: 'no', technicalBackground: 'no', salesMethods: '',
  skillsLacking: 'hotel operations'
};
const evaluate = j => evaluateJob(j, analyzeJob(j), PROFILE);

test('required vs preferred languages', () => {
  const a = analyzeJob(job('Fluency in both English and German is required.'));
  assert.deepEqual(a.languages.map(l => [l.language, l.need]).sort(), [['English', 'required'], ['German', 'required']]);
  const r = evaluate(job('Fluency in both English and German is required.'));
  assert.equal(r.hard.language, 'fail');
  assert.match(r.checks.find(c => c.key === 'language' && c.status === 'fail').label, /German required \(you: elementary\)/);

  const plus = analyzeJob(job('Fluent English; German is a plus.'));
  assert.equal(plus.languages.find(l => l.language === 'German').need, 'preferred');
  assert.equal(evaluate(job('Fluent English; German is a plus.')).hard.language, 'pass');

  assert.equal(evaluate(job('You speak fluent French and English.')).hard.language, 'pass');
});

test('territory words and verbs are not language requirements', () => {
  const a = analyzeJob(job('You will polish your pitch and sell to German customers across the French market.'));
  assert.deepEqual(a.languages, []);
});

test('title and written language signals', () => {
  assert.equal(analyzeJob(job('Great role.', { title: 'Account Executive (German speaking)' })).languages[0].language, 'German');
  assert.equal(analyzeJob(job('Great role.', { title: 'Key Account Manager DACH' })).languages[0].language, 'German');
  const german = 'Wir suchen dich für unser Team und du bist mit der Kundenbetreuung vertraut. Die Rolle ist für dich, wenn du mit Kunden arbeiten willst und das Team unterstützt. '.repeat(4);
  const a = analyzeJob(job(german));
  assert.equal(a.writtenIn, 'de');
  assert.ok(a.languages.some(l => l.language === 'German' && l.need === 'required'));
});

test('hybrid office days, French telework and monthly office days', () => {
  const london = job('This is a hybrid role with 3 days per week in our London office.', { location: 'London, United Kingdom' });
  const a = analyzeJob(london);
  assert.equal(a.workMode.mode, 'hybrid');
  assert.equal(a.workMode.officeDaysPerWeek, 3);
  const r = evaluate(london);
  assert.equal(r.hard.work, 'fail');
  assert.match(r.checks.find(c => c.key === 'work').label, /Hybrid · 3 office days\/week · London/);

  assert.equal(analyzeJob(job('Vous bénéficiez de 2 jours de télétravail par semaine.', { location: 'Paris, France' })).workMode.officeDaysPerWeek, 3);
  const bolt = analyzeJob(job('Hybrid working with a minimum of 12 office days per month.', { location: 'Tallinn, Estonia' }));
  assert.equal(bolt.workMode.mode, 'hybrid');
  assert.equal(bolt.workMode.officeDaysPerWeek, 2.8);
  assert.equal(evaluate(job('Hybrid working with a minimum of 12 office days per month.', { location: 'Tallinn, Estonia' })).hard.work, 'pass');
});

test('hybrid cloud and on-site customer visits are not work modes', () => {
  assert.equal(analyzeJob(job('Sell our hybrid cloud platform. Expect regular on-site visits with customers. This is a fully remote role.')).workMode.mode, 'remote');
});

test('office-only location with no remote wording is inferred on-site', () => {
  const r = evaluate(job('Manage a portfolio of customers.', { location: 'Paris, France' }));
  assert.equal(r.hard.work, 'fail');
  assert.equal(r.checks.find(c => c.key === 'work').inferred, true);
});

test('countries a candidate must live in', () => {
  const fr = evaluate(job('This is a fully remote role. You must be based in France.', { location: 'Remote' }));
  assert.equal(fr.hard.country, 'fail');
  const eu = evaluate(job('Fully remote. You must be based in the EU.', { location: 'Remote' }));
  assert.equal(eu.hard.country, 'pass');
  const listed = evaluate(job('Fully remote role.', { location: 'Remote, France' }));
  assert.equal(listed.hard.country, 'unknown', 'remote listed for one country is a question, not a hard fail');
  assert.equal(analyzeJob(job('Our team helps us grow in the EU and the US.')).countries.list.length, 0);
});

test('years, people management, methods and domain gaps', () => {
  const text = [
    'You have 5+ years of experience in SaaS account management.',
    'You have 3+ years managing a team of account managers.',
    'Experience with MEDDICC is required.',
    'You bring 4+ years of experience in hotel operations.',
    'You will be part of a European-headquartered org, with over 18 years of selling in the VDR business.'
  ].join('\n');
  const a = analyzeJob(job(text));
  const years = a.requirements.find(r => r.kind === 'years');
  assert.equal(years.years, 5);
  assert.ok(a.requirements.some(r => r.kind === 'people-management'));
  assert.ok(a.requirements.some(r => r.kind === 'method' && r.label === 'MEDDICC'));
  assert.ok(a.requirements.some(r => r.kind === 'domain' && /hotel operations/.test(r.label)));
  const r = evaluate(job(text));
  const gapLabels = r.gaps.map(g => g.label);
  assert.ok(gapLabels.includes('People management experience'));
  assert.ok(gapLabels.includes('MEDDICC'));
  assert.ok(gapLabels.some(x => /hotel operations/.test(x)));
  assert.ok(!gapLabels.some(x => /years/.test(x)), '5 years is within 10 years of experience');
});

test('renewal-led vs new-business roles', () => {
  const farmer = analyzeJob(job('Own renewals and expansion across a portfolio of existing customers. Drive retention, upsell and net revenue retention.', { title: 'Account Manager' }));
  assert.equal(farmer.motion.type, 'farmer');
  const hunter = analyzeJob(job('Prospect new logos through outbound and cold outreach. Build your own pipeline and win new business.', { title: 'Account Executive, New Business' }));
  assert.equal(hunter.motion.type, 'hunter');
  assert.ok(evaluate(job('Own renewals and expansion across existing customers and retention.')).relationshipLed);
});

test('no description means unknown, never pass', () => {
  const r = evaluateJob({ title: 'Account Manager', location: 'Remote - Europe', description: '' }, null, PROFILE);
  assert.equal(r.hard.language, 'unknown');
  assert.equal(r.hard.country, 'unknown');
});

test('entity-escaped Greenhouse HTML is readable', () => {
  const html = '&lt;p&gt;Fluency in English and German.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Hybrid, 2 days in office&lt;/li&gt;&lt;/ul&gt;';
  assert.match(plainText(html), /Fluency in English and German\.\n• Hybrid, 2 days in office/);
});

test('language list parsing and badges', () => {
  const map = parseLanguages('French: native; English (fluent); German - elementary; Deutsch: A2');
  assert.equal(map.get('French'), 'native');
  assert.equal(map.get('English'), 'fluent');
  assert.equal(map.get('German'), 'A2');
  const b = badges(evaluate(job('This is a hybrid role with 3 days per week in our London office. Fluency in German required.', { location: 'London' })));
  assert.ok(b.some(x => x.tone === 'bad' && /Hybrid/.test(x.text)));
  assert.ok(b.some(x => x.text === 'German required'));
});

test('"ideal candidate" stays a requirement; "is ideal" is a nice-to-have', () => {
  const a = analyzeJob(job('The ideal candidate speaks fluent German.'));
  assert.equal(a.languages.find(l => l.language === 'German').need, 'required');
  const b = analyzeJob(job('Familiarity with MEDDICC is ideal.'));
  assert.equal(b.requirements.find(r => r.kind === 'method').required, false);
});

test('"hybrid" that is not about office days does not make a remote job hybrid', () => {
  const mode = (text, extra) => analyzeJob(job(text, extra)).workMode.mode;
  const loc = { location: 'Remote - Europe' };
  assert.equal(mode('You have managed renewals with usage-based or hybrid pricing models.', loc), 'remote');
  assert.equal(mode('Some roles, like sales in the US, are hybrid - please check the job description.', loc), 'remote');
  assert.equal(mode('Wellness: with a large on-site gym we support employee fitness.', loc), 'remote');
  assert.equal(mode('This role is on-site in our Paris office.', loc), 'onsite');
  assert.equal(mode('This is a hybrid role reporting to the Regional Director.', loc), 'hybrid');
  assert.equal(mode('You will grow our customer base.', { title: 'Customer Success Manager - Remote', location: 'Portugal' }), 'remote');
  assert.equal(mode('You will grow our customer base.', { location: 'Portugal' }), 'onsite');
});
