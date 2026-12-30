/**
 * Reads a job list copied from LinkedIn (search page or alert) and compares it
 * with the jobs already in Job Radar. It never contacts LinkedIn: the only
 * input is the text, and optionally the links, the user pasted.
 */

import { CITY_COUNTRY } from './matching.mjs';

const MODE = /\((remote|hybrid|on-?site|à distance|a distance|hybride|sur site|télétravail)\)\s*$/i;
const VERIFIED = /\s*(?:\(verified job\)|\(offre vérifiée\)|with verification|avec vérification)\s*$/i;
// Card details that are never a title, a company or a place.
const NOISE = /^(?:·|•|posted\b|reposted\b|publiée?\b|republiée?\b|il y a\b|be an early applicant|soyez parmi|easy apply|candidature simplifiée|actively reviewing|promoted|promue?|saved|viewed|applied|enregistrée?|vue?$|postulé|\d+ (?:school|company|connection|ancien|relation)|\d+ .{0,20}(?:alumni?|connections?) work|how promoted|how ai search|\[how |we found more results|over \d+ applicants|\d+ applicants|dismiss|\d+ results|\d+ (?:minutes?|hours?|days?|weeks?|months?) ago)/i;
const SALARY = /\d[\d.,\s]*k?\s*(?:€|\$|£|eur|usd|chf|gbp)?.{0,25}\/\s*(?:yr|year|hr|hour|mo|month|an|mois)\b/i;

const clean = s => String(s || '')
  .replace(/\[([^\]]+)\]\((?:https?:[^)]*)\)/g, '$1')
  .replace(/[\u200b\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
const norm = s => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "Title (Verified job)Title" or "TitleTitle" → "Title"; '' when not doubled. */
function doubledTitle(line) {
  const m = line.match(/^(.{4,}?)\s*(?:\(verified job\)|\(offre vérifiée\))?\s*\1$/i);
  return m ? m[1].trim() : '';
}

const UNITS = [[/minute/i, 60e3], [/hour|heure/i, 36e5], [/day|jour/i, 864e5], [/week|semaine/i, 7 * 864e5], [/month|mois/i, 30 * 864e5]];
function postedAt(line, now) {
  const m = line.match(/(\d+)\s*(minutes?|hours?|heures?|days?|jours?|weeks?|semaines?|months?|mois)/i);
  if (!m) return '';
  const unit = UNITS.find(([re]) => re.test(m[2]));
  return new Date(now - Number(m[1]) * unit[1]).toISOString();
}

/**
 * @param {string} text what the user pasted
 * @param {{links?: {text: string, id: string}[], now?: number}} [options]
 * @returns {{title,company,location,datePosted,salary,url,applied}[]} one entry
 *   per job; the same job listed for several countries is merged into one.
 */
export function parseLinkedinList(text, { links = [], now = Date.now() } = {}) {
  const lines = String(text || '').split(/\r?\n/).map(clean).filter(x => x && !/^[·•]+$/.test(x));
  const linkByTitle = new Map(links.map(l => [norm(clean(l.text).replace(VERIFIED, '')), l.id]));

  // Where a card starts: [title, index of its company line], or null.
  const cardAt = i => {
    const line = lines[i];
    if (!line || NOISE.test(line)) return null;
    let title = '', next = i + 1;
    const plain = line.replace(VERIFIED, '');
    if (lines[i + 1] && lines[i + 1].replace(VERIFIED, '') === plain) { title = plain; next = i + 2; }
    else title = doubledTitle(line);
    if (!title && MODE.test(lines[i + 2] || '') && !MODE.test(line) && !NOISE.test(lines[i + 1])) title = plain;
    if (!title || !lines[next] || !lines[next + 1]) return null;
    if (NOISE.test(lines[next]) || NOISE.test(lines[next + 1])) return null;
    return [doubledTitle(title) || title, next];
  };

  const found = new Map();
  for (let i = 0; i < lines.length; i++) {
    const card = cardAt(i);
    if (!card) continue;
    const [title, c] = card;
    const job = { title, company: lines[c], location: lines[c + 1], datePosted: '', salary: '', url: '', applied: false };
    let k = c + 2;
    for (; k < lines.length && k < c + 12 && !cardAt(k); k++) {
      const line = lines[k];
      if (!job.datePosted && /^(?:re)?(?:posted|publi)|^il y a|\bago$/i.test(line)) job.datePosted = postedAt(line, now);
      else if (/^(?:applied|postulé)/i.test(line)) job.applied = true;
      else if (!job.salary && SALARY.test(line)) job.salary = line;
    }
    i = k - 1;
    const id = linkByTitle.get(norm(title));
    job.url = id ? 'https://www.linkedin.com/jobs/view/' + id
      : 'https://www.linkedin.com/jobs/search/?keywords=' + encodeURIComponent(title + ' ' + job.company);
    const key = norm(job.company) + '|' + norm(title), same = found.get(key);
    if (!same) { found.set(key, job); continue; }
    if (!same.location.split('; ').includes(job.location)) same.location += '; ' + job.location;
    if (job.datePosted > same.datePosted) same.datePosted = job.datePosted;
    same.applied ||= job.applied;
  }
  return [...found.values()];
}

/** Job links in copied HTML: [{text, id}]. `doc` is a parsed, inert document. */
export function linkedinLinks(doc) {
  return [...doc.querySelectorAll('a[href]')].map(a => {
    const m = a.getAttribute('href').match(/\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})|[?&]currentJobId=(\d{6,})/);
    return m ? { text: a.textContent, id: m[1] || m[2] } : null;
  }).filter(l => l && clean(l.text));
}

const GENERIC = new Set(['remote', 'hybrid', 'site', 'onsite']);
// Words of a location, plus the country of a known city: "Paris" meets "France".
const places = s => {
  const words = norm(s).split(' ').filter(w => w.length > 2 && !GENERIC.has(w));
  const countries = Object.entries(CITY_COUNTRY).filter(([, cities]) => cities.some(c => words.includes(norm(c)))).map(([c]) => norm(c));
  return [...words, ...countries];
};
const sameCompany = (a, b) => {
  const x = norm(a), y = norm(b);
  return Boolean(x && y) && (x === y || (' ' + x + ' ').startsWith(' ' + y + ' ') || (' ' + y + ' ').startsWith(' ' + x + ' '));
};

/**
 * The job already in Job Radar, or null. A same title in a different country
 * counts as a different job, so a new opening is never swallowed.
 */
export function alreadyListed(job, existing) {
  const title = norm(job.title), here = places(job.location);
  return existing.find(e => {
    if (norm(e.title) !== title || !sameCompany(e.company, job.company)) return false;
    const there = places(e.location);
    return !here.length || !there.length || here.some(p => there.includes(p)) || there.some(p => /^(?:europe|emea)$/.test(p));
  }) || null;
}

const ROLE = /\b(?:account|accounts|sales|customer success|client success|csm|renewals?|partner|partners|partnerships?|alliances|channel|relationship|business develop\w*|revenue|commercial\w*|comptes|clientèle|clients|affaires|ventes|key account)\b/i;
const NOT_WANTED = /\b(?:freelance|ind[ée]pendante?|closer|b2c|stage|stagiaire|alternance|intern(?:ship)?|junior|sdr|bdr|sales development|business development representative)\b/i;
/** Is this a sales or account role at all? Used for the owner profile only. */
export const isSalesRole = title => ROLE.test(title) && !NOT_WANTED.test(title);

/** Starting score from the title alone, on the same scale as the scanners. */
export function titleFit(title) {
  const t = String(title).toLowerCase();
  let n = 60;
  if (/enterprise|strategic|global|key account|major|grands comptes/.test(t)) n += 12;
  if (/account manager|account director|renewal|expansion|customer success/.test(t)) n += 12;
  else if (/account executive|sales (?:director|manager|executive)/.test(t)) n += 7;
  return Math.min(n, 84);
}
