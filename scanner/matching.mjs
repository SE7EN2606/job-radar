/**
 * Matching, digest and application-brief logic for the dashboard.
 *
 * Pure ES module (no Node or DOM imports), so it is unit tested in Node and
 * loaded by index.html. It works on the output of requirements.mjs and on the
 * active profile, both of which stay in the browser.
 *
 * Flexibility levels decide how firmly the chosen criteria apply:
 *   strict   – every criterion must be confirmed by the ad, and no gaps
 *   balanced – hide only what the ad says you can't take; unclear stays visible
 *   wide     – balanced, plus office roles in countries you'd move to
 */

export const MODES = ['strict', 'balanced', 'wide'];

/* ------------------------------------------------------------- locations */

// City names that appear without their country in job boards.
const CITY_COUNTRY = {
  France: ['paris', 'lyon', 'marseille', 'toulouse', 'bordeaux', 'lille', 'nantes', 'nice', 'strasbourg', 'rennes', 'montpellier', 'grenoble'],
  Estonia: ['tallinn', 'tartu'],
  Sweden: ['stockholm', 'gothenburg', 'göteborg', 'malmö', 'malmo'],
  Switzerland: ['zurich', 'zürich', 'geneva', 'genève', 'lausanne', 'basel', 'bern', 'zug', 'suisse', 'schweiz'],
  'northern Italy': ['milan', 'milano', 'turin', 'torino', 'bologna', 'verona', 'venice', 'venezia'],
  Prague: ['praha'],
  Slovenia: ['ljubljana'],
  Warsaw: ['warszawa'],
  Portugal: ['lisbon', 'lisboa', 'porto']
};

const split = text => String(text || '').split(/[;\n]+/).map(x => x.trim()).filter(Boolean);
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text, word) => new RegExp(`(?<![\\p{L}])${escapeRe(word)}(?![\\p{L}])`, 'iu').test(text);

/** Is this office location in a place the profile lists as acceptable? */
export function inAcceptedPlace(location, profile = {}) {
  const loc = String(location || '');
  return split(profile.locations).some(place => {
    const cities = Object.entries(CITY_COUNTRY).find(([name]) => name.toLowerCase() === place.toLowerCase());
    return hasWord(loc, place) || Boolean(cities && cities[1].some(city => hasWord(loc, city)));
  });
}

/* ------------------------------------------------------------ visibility */

/**
 * Why a job is hidden, or '' when it is shown.
 * @param {object} result evaluateJob() output
 * @param {object} criteria which criteria are switched on
 */
export function hiddenReason(job, result, criteria, mode = 'balanced', profile = {}) {
  if (!result) return '';
  const strict = mode === 'strict';
  const canMove = mode === 'wide' && inAcceptedPlace(job?.location, profile);
  const { work, language, country } = result.hard;
  if (criteria.work && !canMove && (work === 'fail' || (strict && work === 'unknown'))) return 'work';
  if (criteria.language && (language === 'fail' || (strict && language === 'unknown'))) return 'language';
  if (criteria.country && !canMove && (country === 'fail' || (strict && country === 'unknown'))) return 'country';
  if (criteria.industry && result.industryExcluded) return 'industry';
  if ((criteria.gaps || strict) && result.gaps.length) return 'gaps';
  if (criteria.relationship && !result.relationshipLed) return 'relationship';
  return '';
}

/* ---------------------------------------------------------------- score */

/** Adjust the title-based fit with what the ad says. Every change has a reason. */
export function matchScore(baseFit, analysis, result, profile = {}) {
  let score = Number(baseFit) || 0;
  const reasons = [];
  const add = (points, text) => { score += points; reasons.push({ points, text }); };
  if (!analysis || !result) return { score, reasons };

  // Without the ad, only the title is known: say so and count it for less.
  if (!analysis.hasDescription) { if (result.motion === 'farmer') add(4, 'Account management title'); }
  else if (result.motion === 'farmer') add(8, 'Led by renewals and existing accounts');
  else if (result.motion === 'hunter') add(-12, 'Mostly new business');
  else if (result.relationshipLed) add(3, 'Mix of account growth and new business');

  if (analysis.languages.some(l => l.language === 'French') && /french\s*:\s*(native|fluent)/i.test(profile.languages || '')) {
    add(6, 'Asks for French');
  }
  const industry = String(analysis.industry?.label || '').toLowerCase().replace(/-/g, '');
  const liked = split(profile.preferredIndustries).find(x => industry.includes(x.toLowerCase().replace(/-/g, '')));
  if (liked) add(6, 'Industry you prefer: ' + analysis.industry.label);
  if (result.gaps.length) add(-6 * Math.min(3, result.gaps.length), result.gaps.length + (result.gaps.length === 1 ? ' requirement gap' : ' requirement gaps'));
  if (result.hard.country === 'unknown' && analysis.countries.list.length) add(-6, 'Listed for ' + analysis.countries.list.join(' / ') + ': ask if you can work from home');
  if (!analysis.hasDescription) reasons.push({ points: 0, text: 'Job ad not read yet' });

  score = Math.max(0, Math.min(99, Math.round(score)));
  if (Object.values(result.hard).includes('fail')) score = Math.min(score, 40);
  return { score, reasons };
}

/* --------------------------------------------------------------- digest */

const DAY = 86400000;
const dayStart = ms => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };

/**
 * Newly found jobs, best first. Dates may be day-only ("2026-12-28"), so the
 * window is counted in calendar days: days=1 means since yesterday.
 * @param {Array<{job:object, score:number}>} scored
 */
export function digest(scored, { days = 1, now = Date.now(), limit = 8 } = {}) {
  const from = dayStart(now) - days * DAY;
  const fresh = scored.filter(({ job }) => {
    const seen = Date.parse(job.firstSeenAt || '');
    return Number.isFinite(seen) && seen >= from;
  });
  // One employer often lists the same role once per city: keep the best one.
  const best = new Map();
  for (const row of [...fresh].sort((a, b) => b.score - a.score)) {
    const key = `${row.job.company}|${row.job.title}`.toLowerCase();
    if (!best.has(key)) best.set(key, row);
  }
  const rows = [...best.values()];
  return { total: rows.length, items: rows.slice(0, limit) };
}

/** 'fresh' within 30 hours, otherwise 'stale'; 'unknown' without a date. */
export function freshness(generatedAt, now = Date.now()) {
  const at = Date.parse(generatedAt || '');
  if (!Number.isFinite(at)) return { state: 'unknown', hours: null };
  const hours = Math.max(0, Math.round((now - at) / 3600000));
  return { state: hours <= 30 ? 'fresh' : 'stale', hours };
}

/* ---------------------------------------------------------- application */

/** Text meant to be sent never contains dashes used as punctuation. */
export function withoutDashes(text) {
  return String(text || '')
    .replace(/(\d[km]?)\s*[–—]\s*(?=[€£$]?\d)/gi, '$1 to ')
    .replace(/\s*[–—]\s*/g, ', ')
    .replace(/(\p{L})\s+-\s+(?=\p{L})/gu, '$1, ');
}

/**
 * A complete brief to paste into Claude (or any assistant): the ad, the CV,
 * the checked requirements and the rules. Built and copied in the browser.
 */
export function applicationBrief(job, result, cv, description = '') {
  const lines = (status, required) => (result?.checks || [])
    .filter(c => c.status === status && (!required || c.key.startsWith('req-') || c.key === 'language'))
    .map(c => `- ${c.label}${c.evidence ? ` (ad: "${c.evidence}")` : ''}`);
  const gaps = lines('fail');
  const open = lines('unknown');
  const met = lines('pass', true);
  return [
    `Help me apply for this job: ${job.title} at ${job.company} (${job.location || 'location not stated'}).`,
    '',
    'Give me, in this order:',
    '1. A verdict in two sentences: is it worth applying, and what is the biggest risk.',
    '2. My CV adapted to this ad: headline, three line summary, and only the bullets that should change. Show the old and new wording side by side.',
    '3. A cover note under 150 words.',
    '4. Short answers for a typical application form (motivation, salary expectation left blank for me, availability left blank for me).',
    '5. The gaps the recruiter will ask about, and an honest answer for each.',
    '',
    'Rules:',
    '- Use only facts from my CV below. Never invent experience, figures, employers, tools or methods.',
    '- Name gaps honestly. Do not oversell.',
    '- No dashes used as punctuation, short or long, anywhere in the CV or the letter.',
    '- Write in the language of the job ad. Direct and human, no buzzwords.',
    '',
    'WHAT MY JOB RADAR FOUND IN THE AD',
    'Requirements I meet:', ...(met.length ? met : ['- none confirmed']),
    'Gaps:', ...(gaps.length ? gaps : ['- none found']),
    'Unclear, check with the recruiter:', ...(open.length ? open : ['- nothing']),
    '',
    'MY CV',
    String(cv || '').trim() || '(paste your CV here)',
    '',
    'JOB AD',
    String(description || '').trim() || `(the ad text was not collected, open it here: ${job.applyUrl || job.sourceUrl || ''})`
  ].join('\n');
}

/** Follow up a week after applying, once. */
export function followUp(entry, now = Date.now()) {
  const applied = Date.parse(entry?.appliedAt || '');
  if (!Number.isFinite(applied) || entry.followedUpAt) return { due: false, days: null };
  const days = Math.floor((now - applied) / DAY);
  return { due: days >= 7, days };
}
