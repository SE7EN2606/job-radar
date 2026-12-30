/**
 * Job-description requirement analyzer and candidate matcher.
 *
 * Pure ES module with no Node or DOM imports: the scanners (Node) and the
 * dashboard (browser, via dynamic import) share this one definition.
 *
 * analyzeJob() reads a public job ad and returns NEUTRAL facts, each with the
 * sentence it came from: work mode and office days, languages required,
 * countries a candidate must live in, likely industry, hard requirements and
 * whether the role is renewal-led or new-business-led. Nothing personal.
 *
 * evaluateJob() compares those facts with a candidate profile. It runs in the
 * browser only, so a candidate's languages and gaps are never committed.
 *
 * Every check is pass / fail / unknown / info. Missing evidence is "unknown",
 * never "pass": filters hide only what the ad actually states.
 */

export const ANALYZER_VERSION = 1;

const EVIDENCE_MAX = 240;

/* ------------------------------------------------------------------ text */

/** Accept plain text or (entity-escaped) HTML and return text with line breaks. */
export function plainText(input) {
  let t = String(input || '');
  if (!/<[a-z][^>]*>|&lt;[a-z]/i.test(t)) return t;
  const decode = x => x.replace(/&nbsp;|&#160;/gi, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;|&#x27;/g, "'").replace(/&amp;/g, '&');
  t = decode(decode(t));
  return t.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|li|div|h[1-6]|ul|ol|tr|section)>/gi, '\n').replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n[ \n]*/g, '\n').trim();
}

function clean(text) {
  return String(text || '')
    .replace(/ /g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split into sentences / bullet items. Keeps it simple and predictable. */
export function sentences(text) {
  return String(text || '')
    .split(/\r?\n+/)
    .flatMap(line => clean(line).split(/(?<=[.!?])\s+(?=[A-Z0-9À-Ý•"(])|\s*•\s*|\s+[-–]\s+(?=[A-Z])/))
    .map(s => s.trim())
    .filter(s => s.length > 2);
}

function evidence(sentence) {
  const s = clean(sentence);
  return s.length > EVIDENCE_MAX ? s.slice(0, EVIDENCE_MAX - 1) + '…' : s;
}

function firstMatch(list, re) {
  for (const s of list) if (re.test(s)) return s;
  return '';
}

/* ------------------------------------------------------------- languages */

export const LANGUAGES = {
  English: ['english', 'anglais', 'englisch'],
  French: ['french', 'français', 'francais', 'französisch', 'francophone'],
  German: ['german', 'deutsch', 'allemand', 'germanophone'],
  Dutch: ['dutch', 'nederlands', 'néerlandais', 'neerlandais', 'flemish', 'flamand'],
  Spanish: ['spanish', 'español', 'espagnol', 'castellano'],
  Italian: ['italian', 'italiano', 'italien'],
  Portuguese: ['portuguese', 'português', 'portugais'],
  Polish: ['polish', 'polski', 'polonais'],
  Swedish: ['swedish', 'svenska', 'suédois'],
  Danish: ['danish', 'dansk', 'danois'],
  Norwegian: ['norwegian', 'norsk', 'norvégien'],
  Finnish: ['finnish', 'suomi', 'finnois'],
  Estonian: ['estonian', 'eesti', 'estonien'],
  Russian: ['russian', 'russe'],
  Latvian: ['latvian', 'letton'],
  Lithuanian: ['lithuanian', 'lituanien'],
  Czech: ['czech', 'tchèque'],
  Hungarian: ['hungarian', 'hongrois'],
  Romanian: ['romanian', 'roumain'],
  Greek: ['greek', 'grec'],
  Turkish: ['turkish', 'turc'],
  Arabic: ['arabic', 'arabe'],
  Hebrew: ['hebrew', 'hébreu'],
  Japanese: ['japanese', 'japonais'],
  Chinese: ['mandarin', 'chinese', 'cantonese', 'chinois'],
  Korean: ['korean', 'coréen'],
  Ukrainian: ['ukrainian', 'ukrainien'],
  'A Nordic language': ['nordic language', 'scandinavian language', 'nordic languages', 'scandinavian languages']
};

const LANGUAGE_CONTEXT = /\b(fluen\w*|native|mother tongue|speak\w*|spoken|language|langue|sprache|sprachkenntnisse|bilingu\w*|proficien\w*|written and (?:spoken|verbal)|verbal and written|business[- ]level|working (?:knowledge|proficiency)|c1|c2|b2|courant|maîtrise|maitrise|niveau|parl\w*|communicat\w*)\b|-speaking|\bspeaking\b/i;
const PREFERRED = /\b(a plus|is a plus|plus\b|bonus|nice[- ]to[- ]have|advantage\w*|preferred|desirable|beneficial|an asset|asset|un plus|atout|apprécié\w*|souhaité\w*|would be great|ideally|is ideal|would be ideal|optional|helpful)\b/i;
const REQUIRED = /\b(required|requirement|must|mandatory|essential|need(?:ed)?|fluen\w*|native|proficien\w*|business[- ]level|c1|c2|exigé\w*|obligatoire|courant|indispensable|impératif|bilingu\w*|-speaking|speaking)\b/i;

// English words that are also language names only count when capitalised.
const CASE_SENSITIVE = new Set(['polish', 'turc', 'grec']);
function langRegex(alias) {
  const a = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (CASE_SENSITIVE.has(alias)) return new RegExp(`(?<![\\p{L}])${a[0].toUpperCase() + a.slice(1)}(?![\\p{L}])`, 'u');
  return new RegExp(`(?<![\\p{L}])${a}(?![\\p{L}])`, 'iu');
}
const LANG_PATTERNS = Object.entries(LANGUAGES).map(([name, aliases]) => ({ name, res: aliases.map(langRegex) }));
const ANY_LANGUAGE = new RegExp('(?<![\\p{L}])(?:' + Object.values(LANGUAGES).flat().filter(a => !CASE_SENSITIVE.has(a)).concat(['Polish']).map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}])', 'iu');

/** The clause around a language mention, used to tell "German is a plus" from "fluent German". */
function clauseAround(sentence, index) {
  const before = sentence.slice(0, index);
  const after = sentence.slice(index);
  const start = Math.max(before.lastIndexOf(';'), before.lastIndexOf(','), before.lastIndexOf('('), before.lastIndexOf(':')) + 1;
  const endRel = after.search(/[;,)]/);
  return sentence.slice(start, endRel < 0 ? sentence.length : index + endRel);
}

const STOPWORDS = {
  en: [' the ', ' and ', ' you ', ' with ', ' for ', ' our ', ' will ', ' your '],
  fr: [' et ', ' les ', ' des ', ' pour ', ' avec ', ' vous ', ' nous ', ' une '],
  de: [' und ', ' der ', ' die ', ' wir ', ' mit ', ' für ', ' ist ', ' das ', ' sie '],
  nl: [' het ', ' van ', ' wij ', ' je ', ' voor ', ' met ', ' een ', ' zijn '],
  es: [' el ', ' los ', ' para ', ' con ', ' una ', ' del ', ' las ', ' tu '],
  it: [' il ', ' della ', ' per ', ' con ', ' sono ', ' gli ', ' nel ', ' che '],
  et: [' ja ', ' ning ', ' meie ', ' oled ', ' sinu ', ' või ', ' kui ']
};
const STOPWORD_RES = Object.fromEntries(Object.entries(STOPWORDS).map(([code, words]) =>
  [code, new RegExp('(?<= )(?:' + words.map(w => w.trim()).join('|') + ')(?= )', 'g')]));
const WRITTEN_LANGUAGE_NAME = { de: 'German', nl: 'Dutch', es: 'Spanish', it: 'Italian', et: 'Estonian' };

/** Rough "what language is this ad written in" by stopword frequency. */
export function writtenLanguage(text) {
  const t = ' ' + clean(text).toLowerCase().replace(/[.,;:!?()]/g, ' ') + ' ';
  if (t.length < 400) return '';
  const scores = Object.entries(STOPWORD_RES).map(([code, re]) => [code, (t.match(re) || []).length]);
  scores.sort((a, b) => b[1] - a[1]);
  const [top, second] = scores;
  if (top[1] < 15 || top[1] < second[1] * 1.6) return '';
  return top[0];
}

function analyzeLanguages(title, sents, description) {
  const found = new Map();
  const add = (language, need, ev, inferred = false) => {
    const prev = found.get(language);
    if (prev && (prev.need === 'required' || need === 'preferred')) return;
    found.set(language, { language, need, evidence: evidence(ev), inferred });
  };

  // Title signals: "(German speaking)", "DACH", "Nordics".
  for (const { name, res } of LANG_PATTERNS) {
    for (const re of res) {
      const m = title.match(new RegExp(re.source + '[- ]speaking', 'iu'));
      if (m) add(name, 'required', 'Job title: ' + title);
    }
  }
  if (/\bDACH\b/.test(title)) add('German', 'required', 'Job title covers DACH: ' + title, true);
  if (/\bBenelux\b/i.test(title)) add('Dutch', 'preferred', 'Job title covers Benelux: ' + title, true);
  if (/\bNordics?\b/i.test(title)) add('A Nordic language', 'preferred', 'Job title covers the Nordics: ' + title, true);

  for (const s of sents) {
    if (!ANY_LANGUAGE.test(s)) continue;
    const mentions = [];
    for (const { name, res } of LANG_PATTERNS) {
      for (const re of res) {
        const m = re.exec(s);
        if (m) { mentions.push({ name, index: m.index, alias: m[0] }); break; }
      }
    }
    if (!mentions.length) continue;
    // "English and German", "French/English": a list of languages, not a territory.
    const sorted = [...mentions].sort((x, y) => x.index - y.index);
    const twoLanguages = sorted.some((m, i) => i > 0 &&
      /^\s*(?:,|and|&|\/|or|et|und|\+|as well as)\s*$/i.test(s.slice(sorted[i - 1].index + sorted[i - 1].alias.length, m.index)));
    const speakingForm = mentions.some(m => new RegExp(m.alias + '[- ]speaking', 'i').test(s));
    if (!LANGUAGE_CONTEXT.test(s) && !twoLanguages && !speakingForm) continue;
    // "French market", "German customers" without a language word is a territory, not a requirement.
    const sentencePreferred = PREFERRED.test(s);
    const sentenceRequired = REQUIRED.test(s);
    for (const m of mentions) {
      const clause = clauseAround(s, m.index);
      let need;
      if (PREFERRED.test(clause)) need = 'preferred';
      else if (REQUIRED.test(clause)) need = 'required';
      else if (sentencePreferred && !sentenceRequired) need = 'preferred';
      else need = 'required';
      add(m.name, need, s);
    }
  }

  const written = writtenLanguage(description);
  if (WRITTEN_LANGUAGE_NAME[written]) {
    add(WRITTEN_LANGUAGE_NAME[written], 'required', `The job ad is written in ${WRITTEN_LANGUAGE_NAME[written]}`, true);
  }
  return { written, list: [...found.values()] };
}

/* ------------------------------------------------------------- work mode */

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, ein: 1, zwei: 2, drei: 3, vier: 4 };
const num = v => (/^\d+$/.test(v) ? Number(v) : NUM[String(v).toLowerCase()] ?? null);
const NUMBER = '(\\d{1,2}|one|two|three|four|five|un|une|deux|trois|quatre|cinq|ein|zwei|drei|vier)';
const OFFICE_WORD = '(?:office|bureau|büro|buro|hq|headquarters|on[- ]?site|in[- ]person|présentiel|presentiel|sur site|locaux)';

const HYBRID = /\bhybri(?:d|de)\b(?!\s*(?:cloud|multi|it\b|infrastructure|environments?|workloads?|data|solutions?|deployments?|saas|architecture|integration|events?|model of (?:ai|data)|pricing|(?:total )?compensation|product|sales|inside sales|account|customer|land-and-expand|motion))/i;
// "Some roles are hybrid, check the ad" is company boilerplate, not this job.
const SOME_ROLES_HYBRID = /\bsome (?:of our )?(?:roles|positions|jobs|teams)\b[^.;]*\bhybrid\b/i;
const ONSITE = new RegExp(
  '\\b(?:on[- ]?site|in[- ]office|office[- ]based|fully in[- ]person|in[- ]person role|work(?:ing)? from (?:our|the) [\\w -]{0,25}office|based (?:in|at|out of) our [\\w ,-]{0,30}(?:office|hq|headquarters)|100\\s*% (?:on[- ]?site|présentiel)|présentiel|sur site|vor ort)\\b(?!\\s*(?:visits?|meetings?|with (?:customers|clients)|customer|client|events?|(?:[\\w-]+ )?(?:gyms?|fitness|wellness|parking|childcare|cafeteria|canteen|restaurants?|catering|lunch(?:es)?|meals?|perks|amenities)))',
  'i'
);
const REMOTE_STRONG = /\b(?:fully[- ]remote|100\s*%\s*remote|remote[- ]first|full[- ]remote|work from anywhere|remote (?:role|position|job|opportunity)|(?:this|the) (?:role|position) is remote|t[eé]l[eé]travail (?:complet|total|à 100\s*%|100\s*%)|full[- ]time remote|work(?:ing)? remotely|home[- ]based|remote within|remote across|remote[- ]friendly|anywhere in (?:europe|the eu|emea))\b/i;
const REMOTE_LOCATION = /\b(?:remote|home[- ]?office|anywhere|t[eé]l[eé]travail|distributed)\b/i;

const OFFICE_DAYS = '(?:office|in-office|on-?site|in-person|présentiel)\\s+(?:days?|jours?)';
function officeDaysFrom(s) {
  let m = s.match(new RegExp(NUMBER + '\\s*(?:\\+|or more|ou plus)?\\s*(?:-\\s*\\d\\s*)?(?:(?:office|in-office|on-?site|in-person)\\s+)?(?:days?|jours?|tage?n?)\\s*(?:a|per|each|every|par|pro|/|in the)?\\s*(month|mois|monat)\\b', 'i'));
  if (m && new RegExp(OFFICE_WORD, 'i').test(s)) return { perWeek: Math.round((num(m[1]) / 4.3) * 10) / 10, text: m[0] };
  m = s.match(new RegExp(NUMBER + '\\s*(?:\\+|or more)?\\s*' + OFFICE_DAYS, 'i'));
  if (m) return { perWeek: num(m[1]), text: m[0] };
  m = s.match(new RegExp(NUMBER + '\\s*(?:\\+|or more|ou plus)?\\s*(?:-\\s*\\d\\s*)?(?:days?|jours?|tage?n?)\\s*(?:a|per|each|every|par|pro|/)?\\s*(?:week|semaine|woche)?[^.;]{0,45}?' + OFFICE_WORD, 'i'));
  if (m) return { perWeek: num(m[1]), text: m[0] };
  m = s.match(new RegExp(OFFICE_WORD + '[^.;]{0,30}?\\b' + NUMBER + '\\s*(?:days?|jours?|tage?n?)', 'i'));
  if (m) return { perWeek: num(m[1]), text: m[0] };
  m = s.match(new RegExp(NUMBER + '\\s*jours?\\s*(?:de\\s*)?t[ée]l[ée]travail', 'i'));
  if (m) return { perWeek: Math.max(0, 5 - num(m[1])), text: m[0] };
  return null;
}

function analyzeWorkMode(location, sents, hasDescription, title = '') {
  const hybridSentence = firstMatch(sents.filter(s => !SOME_ROLES_HYBRID.test(s)), HYBRID) || sents.find(s => officeDaysFrom(s)) || '';
  const days = (hybridSentence && officeDaysFrom(hybridSentence)) || sents.map(officeDaysFrom).find(Boolean) || null;
  if (hybridSentence || days) {
    return { mode: 'hybrid', officeDaysPerWeek: days ? days.perWeek : null, evidence: evidence(hybridSentence || days.text), source: 'description' };
  }
  const remoteSentence = firstMatch(sents, REMOTE_STRONG);
  const onsiteSentence = firstMatch(sents, ONSITE);
  if (onsiteSentence && !remoteSentence) return { mode: 'onsite', officeDaysPerWeek: 5, evidence: evidence(onsiteSentence), source: 'description' };
  if (remoteSentence) return { mode: 'remote', officeDaysPerWeek: 0, evidence: evidence(remoteSentence), source: 'description' };
  if (REMOTE_LOCATION.test(location)) return { mode: 'remote', officeDaysPerWeek: 0, evidence: 'Location field: ' + location, source: 'location' };
  if (REMOTE_LOCATION.test(title)) return { mode: 'remote', officeDaysPerWeek: 0, evidence: 'Job title: ' + title, source: 'title' };
  if (location && !/^(unspecified|—|-|n\/a)$/i.test(location.trim())) {
    return {
      mode: 'onsite', officeDaysPerWeek: null, inferred: true, source: 'location',
      evidence: `Location field shows "${location}"` + (hasDescription ? ' and the ad never mentions remote work' : ' with no remote option')
    };
  }
  return { mode: 'unknown', officeDaysPerWeek: null, evidence: '', source: '' };
}

/* ------------------------------------------------------------- countries */

export const COUNTRIES = {
  France: ['france', 'french territory'], Germany: ['germany', 'deutschland', 'allemagne'],
  'United Kingdom': ['united kingdom', 'uk', 'u\\.k\\.', 'england', 'great britain', 'royaume-uni'],
  Ireland: ['ireland', 'irlande'], Spain: ['spain', 'espagne', 'españa'], Portugal: ['portugal'],
  Italy: ['italy', 'italie', 'italia'], Netherlands: ['netherlands', 'the netherlands', 'pays-bas', 'holland'],
  Belgium: ['belgium', 'belgique', 'belgië'], Luxembourg: ['luxembourg'], Switzerland: ['switzerland', 'suisse', 'schweiz'],
  Austria: ['austria', 'autriche', 'österreich'], Poland: ['poland', 'pologne', 'polska'],
  Czechia: ['czechia', 'czech republic', 'république tchèque'], Sweden: ['sweden', 'suède'], Denmark: ['denmark', 'danemark'],
  Norway: ['norway', 'norvège'], Finland: ['finland', 'finlande'], Estonia: ['estonia', 'estonie', 'eesti'],
  Latvia: ['latvia', 'lettonie'], Lithuania: ['lithuania', 'lituanie'], Romania: ['romania', 'roumanie'],
  Bulgaria: ['bulgaria', 'bulgarie'], Greece: ['greece', 'grèce'], Hungary: ['hungary', 'hongrie'],
  Croatia: ['croatia', 'croatie'], Slovenia: ['slovenia', 'slovénie'], Slovakia: ['slovakia', 'slovaquie'],
  'United States': ['united states', 'usa', 'u\\.s\\.', 'us'], Canada: ['canada'], India: ['india', 'inde'], Israel: ['israel', 'israël']
};
const REGIONS = { Europe: ['europe', 'european union', 'the eu', 'eu', 'eea', 'emea', 'european'] };

// Short codes (US, EU, UK, EEA, EMEA) only match in capitals, so "us" or
// "eu" inside ordinary words and pronouns never count as a country.
const SHORT_CODES = new Set(['us', 'u\\.s\\.', 'uk', 'u\\.k\\.', 'eu', 'eea', 'emea', 'usa']);
const COUNTRY_RES = Object.entries({ ...COUNTRIES, ...REGIONS }).map(([name, aliases]) => {
  const long = aliases.filter(a => !SHORT_CODES.has(a));
  const short = aliases.filter(a => SHORT_CODES.has(a)).map(a => a.toUpperCase());
  const parts = [];
  if (long.length) parts.push(`(?<![\\p{L}])(?:${long.join('|')})(?![\\p{L}])`);
  const longRe = long.length ? new RegExp(parts[0], 'iu') : null;
  const shortRe = short.length ? new RegExp(`(?<![\\p{L}])(?:${short.join('|')})(?![\\p{L}])`, 'u') : null;
  return { name, re: { test: s => Boolean((longRe && longRe.test(s)) || (shortRe && shortRe.test(s))) } };
});

const RESIDENCE = [
  /\b(?:must|need to|needs to|should|required to|have to|will need to|are expected to)\s+(?:be\s+)?(?:currently\s+)?(?:based|located|living|reside|resident|residing|domiciled)\b/i,
  /\b(?:you are|you're|you must be|candidates?\s+(?:must|should)\s+be|applicants?\s+(?:must|should)\s+be|ideal candidate is)\s+(?:currently\s+)?(?:based|located|living|residing)\s+in\b/i,
  /\b(?:right|authori[sz]ation|authori[sz]ed|eligib\w*|permit\w*|legally (?:able|allowed))\s+to\s+work\s+in\b/i,
  /\bwork(?:ing)? (?:authori[sz]ation|permit|visa)\b/i,
  /\b(?:open (?:only )?to|only (?:open to|hire|hiring|accept\w*|consider\w*)|hiring in|we can (?:only )?(?:hire|employ))\b[^.]{0,60}\b(?:candidates|applicants|people|residents|based|located|in)\b/i,
  /\b(?:this|the) (?:role|position|job) (?:is|will be|requires you to be) (?:based|located) in\b/i,
  /\b(?:résider|résidant|résident|domicilié\w*|être basé\w*|basé\(?e?\)? en|localisé\w* en)\b/i,
  /\bautorisation de travail\b/i
];

function countriesIn(s) {
  return COUNTRY_RES.filter(({ re }) => re.test(s)).map(x => x.name);
}

function analyzeCountries(location, sents, workMode) {
  for (const s of sents) {
    if (!RESIDENCE.some(re => re.test(s))) continue;
    const list = countriesIn(s);
    if (list.length) return { list, evidence: evidence(s), inferred: false };
  }
  // "Remote - Germany", "Paris, France, Remote": remote but tied to one country.
  // Also "France" or "Paris, France" on a remote role: remote, but listed for that country.
  if (workMode.mode === 'remote') {
    const list = countriesIn(location).filter(x => x !== 'Europe');
    const region = countriesIn(location).includes('Europe');
    if (list.length && !region) return { list, evidence: 'Location field: ' + location, inferred: true };
  }
  return { list: [], evidence: '', inferred: false };
}

/* -------------------------------------------------------------- industry */

const INDUSTRIES = [
  ['Retail / E-commerce', /\b(retail\w*|e-?commerce|merchandis\w*|omnichannel|shoppers?|d2c|dtc|marketplaces?|brands and retailers|consumer brands|cpg|fmcg)\b/gi],
  ['Hospitality / Travel', /\b(hotels?|hotel\w*|hospitality|hôtel\w*|travel|restaurants?|property management system|short[- ]term rentals?|vacation rentals?)\b/gi],
  ['Cybersecurity', /\b(cyber\s?security|security operations|threat\w*|endpoint|siem|zero trust|ransomware|identity security|firewalls?|vulnerabilit\w*|attack surface)\b/gi],
  ['Developer tools / Cloud infrastructure', /\b(developers?|devops|kubernetes|open[- ]source|cloud infrastructure|observability|ci\/cd|infrastructure as code|databases?|storage|data center|finops)\b/gi],
  ['Data / Analytics', /\b(data platform|analytics|business intelligence|data warehouse|data integration|data quality)\b/gi],
  ['Fintech / Payments', /\b(payments?|fintech|banking|banks?|lending|card issuing|treasury|accounts payable|fraud)\b/gi],
  ['Insurance', /\b(insurance|insurtech|insurers?|underwriting|claims|brokers?)\b/gi],
  ['HR / Payroll', /\b(payroll|hr tech|human resources|recruiting software|talent acquisition|employee experience|workforce management)\b/gi],
  ['Sales & marketing tech', /\b(crm|martech|marketing automation|sales engagement|customer engagement|adtech|advertising|lead generation)\b/gi],
  ['Healthcare / Life sciences', /\b(healthcare|clinical|pharma\w*|life sciences|hospitals?|patients?|medtech|medical|biotech\w*)\b/gi],
  ['Logistics / Supply chain', /\b(logistics|supply chain|warehous\w*|shipping|freight|parcel\w*|fulfil+ment|carriers?)\b/gi],
  ['Manufacturing / Industrial', /\b(manufactur\w*|industrial|factor(?:y|ies)|plant floor|engineering teams|plm|cad)\b/gi],
  ['Energy / Climate', /\b(energy|utilities|renewables?|carbon|esg|climate|decarboni\w*)\b/gi],
  ['Education / Learning', /\b(e-?learning|education|edtech|corporate training|lms|language training|learning and development|universit(?:y|ies))\b/gi],
  ['Legal / Compliance', /\b(legal|compliance|governance|grc|regulatory|contract management)\b/gi],
  ['Telecom', /\b(telecom\w*|5g|mobile operators?|connectivity|iot)\b/gi],
  ['Public sector', /\b(public sector|government|secteur public|administrations? publiques?|municipalit\w*)\b/gi],
  ['Mobility / Automotive', /\b(automotive|mobility|ride[- ]hailing|fleets?|vehicles?|ev charging)\b/gi]
];

function analyzeIndustry(statedIndustry, title, description) {
  const text = (title + ' ' + description).slice(0, 12000);
  const scored = INDUSTRIES.map(([label, re]) => {
    const hits = text.match(re) || [];
    return { label, hits: hits.length, words: [...new Set(hits.map(h => h.toLowerCase()))].slice(0, 4) };
  }).filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits);
  const stated = clean(statedIndustry);
  if (stated && !/^(not specified|unknown|—|-|technology \/ saas)$/i.test(stated)) {
    return { label: stated, source: 'stated', evidence: 'Industry listed for this employer: ' + stated, alt: scored.slice(0, 2).map(x => x.label) };
  }
  if (scored.length && scored[0].hits >= 3) {
    return { label: scored[0].label, source: 'description', evidence: 'Frequent words in the ad: ' + scored[0].words.join(', '), alt: scored.slice(1, 3).map(x => x.label) };
  }
  return { label: '', source: '', evidence: '', alt: scored.slice(0, 2).map(x => x.label) };
}

/* ---------------------------------------------------------- requirements */

const REQUIREMENT_CONTEXT = /\b(experience|experienced|background|years?|yrs|proven|track record|knowledge|familiar\w*|expertise|understanding|you have|you bring|you've|you are|required|requirements?|must|minimum|at least|ideally|qualifications?|skills?|expérience|ans d'|maîtrise|connaissance|exigé|profil)\b/i;
const METHODS = /\b(MEDDP?ICC?|MEDDIC|Challenger(?: Sale| methodology)?|SPIN(?: Selling)?|Sandler|Command of the Message|Value Selling|Miller Heiman|Force Management|Solution Selling|Target Account Selling|BANT)\b/g;

const GENERIC_DOMAIN = /^(?:sales|selling|b2b|saas|b2b saas|enterprise|enterprise sales|software|the software industry|technology|tech|account management|customer success|a similar role|similar roles?|a fast[- ]paced\b.*|fast[- ]paced\b.*|startups?|scale[- ]?ups?|a startup\b.*|crm|salesforce|hubspot|closing\b.*|negotiat\w*|complex\b.*|managing\b.*|building\b.*|working\b.*|a\b.*|an\b.*|this\b.*|it|that|them|customers?|clients?|people|teams?)$/i;

function analyzeRequirements(sents) {
  const out = [];
  const seen = new Set();
  const push = (item) => {
    const key = item.kind + ':' + (item.label || '').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(item);
  };
  let maxYears = null;
  for (const s of sents) {
    const requirementish = REQUIREMENT_CONTEXT.test(s);
    const preferred = PREFERRED.test(s);
    const required = !preferred;
    const ev = evidence(s);

    if (requirementish) {
      const aboutCompany = /headquartered|founded|in business|our history|company history|track record of (?:the|our) company/i.test(s) ||
        (/\b(?:we|we've|we're|our|org)\b/i.test(s) && !/\b(?:you|your|you've|candidates?|vous)\b/i.test(s));
      for (const m of aboutCompany ? [] : s.matchAll(/(\d{1,2})\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:years?|yrs|ans|jahre)\b(?:\s*(?:of|d'|de|in|within)?\s*(?:[\p{L}-]+\s+){0,4}?)(?:experience|expérience|erfahrung|background|track record|role|position|sales|selling|account|carrying|quota|closing|managing)/giu)) {
        const years = Number(m[1]);
        if (years >= 1 && years <= 25) {
          if (!maxYears || years > maxYears.years) maxYears = { kind: 'years', label: years + '+ years of experience', years, required, evidence: ev };
        }
      }
    }

    if (/\b(?:people management|manag(?:e|ing) (?:a |the |your own )?(?:team|people|direct reports|managers)|lead(?:ing)? (?:a )?team of|team leadership|direct reports|line management|managerial experience|(?:people |team )?management experience|experience (?:as a|in a) (?:team )?(?:lead|leader|manager)|team lead experience|encadrement|management d'équipe|manager une équipe)\b/i.test(s) && requirementish) {
      push({ kind: 'people-management', label: 'People management experience', required, evidence: ev });
    }
    if (/\b(?:technical (?:background|degree|expertise|aptitude)|engineering (?:background|degree)|computer science|software engineering background|hands-on (?:technical|coding)|it infrastructure|linux|kubernetes|networking (?:background|experience|knowledge)|cloud (?:infrastructure|architecture)|devops|security certifications?|cissp|aws certif\w*|azure certif\w*)\b/i.test(s) && requirementish) {
      push({ kind: 'technical', label: 'Technical / IT background', required, evidence: ev });
    }
    for (const m of s.matchAll(METHODS)) {
      const name = m[1].replace(/^MEDDP?ICC?$|^MEDDIC$/i, x => x.toUpperCase());
      push({ kind: 'method', label: name, required, evidence: ev });
    }
    if (requirementish) {
      const re = /\b(?:experience|background|track record|expertise|knowledge)\s+(?:in|within|with|of|selling (?:in|into|to)|selling)\s+(?:the\s+)?([a-z0-9][a-z0-9&/'\- ]{2,55}?)(?=\s*(?:[.;,():]|$|\s(?:is|are|and|or|a plus|preferred|required|highly|would|will|strongly|industry|sector|space|market|environments?|companies|organi[sz]ations|businesses)\b))/gi;
      for (const m of s.matchAll(re)) {
        let phrase = m[1].trim().replace(/\s+/g, ' ');
        // Skip verb phrases ("exceeding targets…") and generic sales wording.
        if (phrase.split(' ').length > 7 || GENERIC_DOMAIN.test(phrase) || /^[a-z]+ing\b/i.test(phrase)) continue;
        push({ kind: 'domain', label: 'Experience in ' + phrase, phrase, required, evidence: ev });
      }
    }
    const scale = s.match(/([$€£]\s?\d+(?:[.,]\d+)?\s?(?:m|k|mm|million|bn)\+?)\s*(?:\+\s*)?(?:in\s+|of\s+)?(?:annual(?:ly)?\s+)?(arr|acv|tcv|quota|deals?|book of business|portfolio|revenue|new business)/i);
    if (scale && requirementish) push({ kind: 'scale', label: scale[1].replace(/\s/g, '') + ' ' + scale[2].toLowerCase(), required, evidence: ev });
    const travel = s.match(/(\d{1,2})\s*%\s*(?:of (?:the )?time\s+)?(?:travel\w*)|travel\w*\s+(?:up to\s+|approximately\s+|about\s+|~\s*)?(\d{1,2})\s*%|\b(extensive|frequent|significant|regular) travel\b/i);
    if (travel) push({ kind: 'travel', label: travel[1] || travel[2] ? (travel[1] || travel[2]) + '% travel' : travel[3].toLowerCase() + ' travel', required: false, evidence: ev });
    if (/\b(?:security clearance|habilitation (?:secret|défense)|sc clearance|driving licen[cs]e|permis b)\b/i.test(s)) {
      push({ kind: 'other', label: (s.match(/security clearance|habilitation[^,.;]*|sc clearance|driving licen[cs]e|permis b/i) || ['Special requirement'])[0], required, evidence: ev });
    }
  }
  if (maxYears) out.unshift(maxYears);
  return out;
}

/* ---------------------------------------------------------------- motion */

const RENEWAL = /\b(renewals?|retention|retain|churn|expansion|expand\w*|upsell\w*|up-sell\w*|cross-sell\w*|existing (?:customers?|clients?|accounts?|portfolio|relationships?)|install(?:ed)? base|account growth|grow(?:ing)? (?:existing |the |your )?(?:accounts?|customers?|portfolio)|net (?:revenue|dollar) retention|nrr|grr|book of business|portfolio of (?:existing )?(?:customers|accounts|clients)|farming|long-term relationships?|trusted advisor|adoption)\b/gi;
const NEW_BUSINESS = /\b(new business|new logos?|net[- ]new|hunt\w*|prospect\w*|cold (?:call\w*|outreach|email\w*)|outbound|greenfield|new customer acquisition|self-sourc\w*|pipeline generation|generate (?:your own )?pipeline|build(?:ing)? (?:your own |a |the )?pipeline|open(?:ing)? (?:new|the) (?:markets?|territor\w*|accounts?)|win new|land and expand|new customers?|white space)\b/gi;

function analyzeMotion(title, sents, description) {
  const text = description.slice(0, 15000);
  let renewal = (text.match(RENEWAL) || []).length;
  let newBiz = (text.match(NEW_BUSINESS) || []).length;
  if (/account manager|customer success|\bcsm\b|renewal|client success|relationship manager|account management|partner success/i.test(title)) renewal += 3;
  if (/new business|hunter|new logo|business development|acquisition/i.test(title)) newBiz += 3;
  let type = 'unknown';
  if (renewal >= 3 && renewal >= newBiz * 2) type = 'farmer';
  else if (newBiz >= 3 && newBiz >= renewal * 2) type = 'hunter';
  else if (renewal >= 2 && newBiz >= 2) type = 'mixed';
  const ev = type === 'hunter' ? firstMatch(sents, new RegExp(NEW_BUSINESS.source, 'i')) : firstMatch(sents, new RegExp(RENEWAL.source, 'i'));
  return { type, renewalSignals: renewal, newBusinessSignals: newBiz, evidence: evidence(ev || '') };
}

/* --------------------------------------------------------------- analyze */

/**
 * @param {{title?:string, location?:string, description?:string, industry?:string}} job
 */
export function analyzeJob(job) {
  const title = clean(job?.title);
  const location = clean(job?.location);
  const raw = plainText(job?.description);
  const description = clean(raw);
  const hasDescription = description.length >= 200;
  const sents = hasDescription ? sentences(raw) : [];
  const workMode = analyzeWorkMode(location, sents, hasDescription, title);
  return {
    version: ANALYZER_VERSION,
    hasDescription,
    workMode,
    languages: analyzeLanguages(title, sents, hasDescription ? description : '').list,
    writtenIn: hasDescription ? writtenLanguage(description) : '',
    countries: analyzeCountries(location, sents, workMode),
    industry: analyzeIndustry(job?.industry || '', title, description),
    requirements: analyzeRequirements(sents),
    motion: analyzeMotion(title, sents, description)
  };
}

/* ------------------------------------------------------- candidate match */

const SPEAKS = /\b(native|mother tongue|fluent|bilingual|professional|full professional|advanced|c1|c2|courant|bilingue|maternelle)\b/i;

/** "French: native; English: fluent; German: elementary" → Map(language → level) */
export function parseLanguages(text) {
  const map = new Map();
  for (const part of String(text || '').split(/[;\n]+/)) {
    const m = part.match(/^\s*([^:(–-]+?)\s*(?:[:(–-]\s*([^)]*))?\)?\s*$/);
    if (!m) continue;
    const name = m[1].trim().toLowerCase();
    const level = (m[2] || 'fluent').trim();
    const canonical = Object.entries(LANGUAGES).find(([lang, aliases]) => lang.toLowerCase() === name || aliases.includes(name));
    map.set(canonical ? canonical[0] : m[1].trim(), level);
  }
  return map;
}

const list = text => String(text || '').split(/[;\n,]+/).map(x => x.trim()).filter(Boolean);
const yes = v => /^(yes|true|y|oui|1)$/i.test(String(v ?? '').trim());
const no = v => /^(no|false|n|non|0)$/i.test(String(v ?? '').trim());

function words(text) {
  return new Set(String(text || '').toLowerCase().split(/[^\p{L}\p{N}+#]+/u).filter(w => w.length > 3));
}

/**
 * Compare an analysis with a candidate profile.
 * Profile fields (all optional, plain strings from the settings form):
 *  languages, onsiteCities, remoteCountries, excludedIndustries,
 *  skillsHave, skillsLacking, yearsExperience, managedPeople,
 *  technicalBackground, salesMethods, experience, linkedinProfileText.
 * @returns {{checks: Array, hard: {work:string, language:string, country:string}, industryExcluded:boolean, gaps:Array, motion:string}}
 */
export function evaluateJob(job, analysis, profile = {}) {
  const a = analysis || analyzeJob(job);
  const checks = [];
  const location = clean(job?.location);

  // 1. Work mode / office location
  const cities = list(profile.onsiteCities);
  const cityOk = cities.some(c => location.toLowerCase().includes(c.toLowerCase()));
  const wm = a.workMode;
  let work;
  if (wm.mode === 'remote') work = { status: 'pass', label: 'Remote' };
  else if (wm.mode === 'unknown') work = { status: 'unknown', label: 'Work mode not stated' };
  else if (cityOk) work = { status: 'pass', label: (wm.mode === 'hybrid' ? 'Hybrid' : 'On-site') + ' in ' + location };
  else if (wm.mode === 'hybrid' && wm.officeDaysPerWeek !== null && wm.officeDaysPerWeek < 1) work = { status: 'pass', label: 'Hybrid, occasional office (' + wm.officeDaysPerWeek + ' day/week)' };
  else {
    const days = wm.officeDaysPerWeek && wm.mode === 'hybrid' ? ' · ' + wm.officeDaysPerWeek + ' office day' + (wm.officeDaysPerWeek === 1 ? '' : 's') + '/week' : '';
    work = { status: cities.length ? 'fail' : 'unknown', label: (wm.mode === 'hybrid' ? 'Hybrid' : 'On-site') + days + (location ? ' · ' + location : '') };
  }
  checks.push({ key: 'work', title: 'Work mode', ...work, evidence: wm.evidence, inferred: Boolean(wm.inferred) });

  // 2. Languages
  const spoken = parseLanguages(profile.languages);
  const levelOf = lang => spoken.get(lang) || '';
  const missing = a.languages.filter(l => l.need === 'required' && !SPEAKS.test(levelOf(l.language)));
  const optional = a.languages.filter(l => l.need === 'preferred' && !SPEAKS.test(levelOf(l.language)));
  if (!spoken.size) checks.push({ key: 'language', title: 'Languages', status: a.languages.length ? 'unknown' : 'info', label: a.languages.length ? a.languages.map(l => l.language + (l.need === 'preferred' ? ' (plus)' : '')).join(', ') : 'No language requirement found', evidence: a.languages[0]?.evidence || '' });
  else if (missing.length) {
    for (const l of missing) {
      checks.push({ key: 'language', title: 'Languages', status: 'fail', label: l.language + ' required' + (levelOf(l.language) ? ' (you: ' + levelOf(l.language) + ')' : ''), evidence: l.evidence, inferred: l.inferred });
    }
  } else if (a.languages.some(l => l.need === 'required')) {
    checks.push({ key: 'language', title: 'Languages', status: 'pass', label: a.languages.filter(l => l.need === 'required').map(l => l.language).join(' + ') + ' required: you speak them', evidence: a.languages.find(l => l.need === 'required').evidence });
  } else {
    checks.push({ key: 'language', title: 'Languages', status: a.hasDescription ? 'pass' : 'unknown', label: a.hasDescription ? 'No other language required' : 'Not checked (no job description)', evidence: '' });
  }
  for (const l of optional) checks.push({ key: 'language-plus', title: 'Languages', status: 'info', label: l.language + ' is a plus', evidence: l.evidence });

  // 3. Countries the candidate must live in
  const allowed = list(profile.remoteCountries).map(x => x.toLowerCase());
  const allowsEU = allowed.some(x => /^(eu|europe|european union|eea|emea)$/.test(x));
  const c = a.countries;
  if (!c.list.length) checks.push({ key: 'country', title: 'Where you must live', status: a.hasDescription ? 'pass' : 'unknown', label: a.hasDescription ? 'No country restriction found' : 'Not checked (no job description)', evidence: '' });
  else {
    const ok = c.list.some(x => allowed.includes(x.toLowerCase()) || (x === 'Europe' && allowsEU));
    const label = (c.inferred ? 'Remote listed for ' : 'Must be based in ') + c.list.join(' / ');
    const status = ok ? 'pass' : !allowed.length ? 'unknown' : c.inferred ? 'unknown' : 'fail';
    checks.push({ key: 'country', title: 'Where you must live', status, label: ok ? label + ': OK' : label + (c.inferred ? ': ask if ' + (list(profile.remoteCountries)[0] || 'your country') + ' works' : ''), evidence: c.evidence, inferred: c.inferred });
  }

  // 4. Industry
  const excluded = list(profile.excludedIndustries).map(x => x.toLowerCase());
  const industryText = [a.industry.label, ...(a.industry.alt || [])].join(' | ').toLowerCase();
  const primary = (a.industry.label || '').toLowerCase();
  const industryExcluded = Boolean(primary) && excluded.some(x => primary.includes(x));
  checks.push({ key: 'industry', title: 'Industry', status: industryExcluded ? 'fail' : a.industry.label ? 'info' : 'unknown', label: a.industry.label || (industryText ? 'Unclear (maybe ' + (a.industry.alt || []).join(', ') + ')' : 'Unclear'), evidence: a.industry.evidence });

  // 5. Hard requirements → gaps
  const have = words([profile.skillsHave, profile.experience, profile.linkedinProfileText].join(' '));
  const lacking = list(profile.skillsLacking).map(x => x.toLowerCase());
  const methods = list(profile.salesMethods).map(x => x.toLowerCase());
  const years = Number(profile.yearsExperience) || 0;
  const gaps = [];
  for (const r of a.requirements) {
    let status = 'info';
    const text = (r.label + ' ' + r.evidence).toLowerCase();
    if (lacking.some(x => text.includes(x))) status = r.required ? 'fail' : 'unknown';
    else if (r.kind === 'years') status = years ? (r.years > years ? (r.required ? 'fail' : 'unknown') : 'pass') : 'unknown';
    else if (r.kind === 'people-management') status = yes(profile.managedPeople) ? 'pass' : no(profile.managedPeople) ? (r.required ? 'fail' : 'unknown') : 'unknown';
    else if (r.kind === 'technical') status = yes(profile.technicalBackground) ? 'pass' : no(profile.technicalBackground) ? (r.required ? 'fail' : 'unknown') : 'unknown';
    else if (r.kind === 'method') status = methods.some(m => r.label.toLowerCase().includes(m) || m.includes(r.label.toLowerCase())) ? 'pass' : (methods.length || r.required ? (r.required ? 'fail' : 'unknown') : 'unknown');
    else if (r.kind === 'domain') {
      const phraseWords = [...words(r.phrase)];
      status = phraseWords.length && phraseWords.some(w => have.has(w)) ? 'pass' : 'unknown';
    } else if (r.kind === 'other') status = r.required ? 'unknown' : 'info';
    const check = { key: 'req-' + r.kind, title: r.required ? 'Requirement' : 'Nice to have', status, label: r.label, evidence: r.evidence, required: r.required };
    checks.push(check);
    if (status === 'fail') gaps.push(check);
  }

  // 6. Hunter vs farmer
  const m = a.motion;
  const motionLabel = { farmer: 'Renewal / relationship-led', hunter: 'New-business (hunter)', mixed: 'Mix of new business and account growth', unknown: 'Unclear' }[m.type];
  checks.push({ key: 'motion', title: 'Role type', status: 'info', label: motionLabel + ' (' + m.renewalSignals + ' account-growth vs ' + m.newBusinessSignals + ' new-business signals)', evidence: m.evidence });

  const statusOf = key => {
    const list = checks.filter(x => x.key === key);
    if (list.some(x => x.status === 'fail')) return 'fail';
    if (list.some(x => x.status === 'unknown')) return 'unknown';
    return list.length ? 'pass' : 'unknown';
  };
  return {
    checks,
    hard: { work: statusOf('work'), language: statusOf('language'), country: statusOf('country') },
    industryExcluded,
    gaps,
    motion: m.type,
    relationshipLed: m.type === 'farmer' || (m.type === 'mixed' && m.renewalSignals >= m.newBusinessSignals)
  };
}

/** Short badges for the job list (failed hard checks first). */
export function badges(result) {
  const out = [];
  for (const c of result.checks) {
    if (c.status !== 'fail') continue;
    if (c.key === 'work') out.push({ tone: 'bad', text: c.label });
    else if (c.key === 'language' || c.key === 'country' || c.key === 'industry') out.push({ tone: 'bad', text: c.label.replace(/ \(you: .*\)$/, '').replace(/: ask if .*$/, '') });
  }
  const country = result.checks.find(c => c.key === 'country' && c.status === 'unknown' && c.inferred);
  if (country) out.push({ tone: 'warn', text: country.label.replace(/^Remote listed for /, '').replace(/:.*$/, '') + ' only?' });
  if (result.gaps.length) out.push({ tone: 'warn', text: result.gaps.length + ' gap' + (result.gaps.length === 1 ? '' : 's') });
  if (result.motion === 'farmer') out.push({ tone: 'good', text: 'Renewal-led' });
  return out.slice(0, 4);
}
