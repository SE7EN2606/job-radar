# Job Radar

A lightweight dashboard for reviewing senior SaaS job opportunities, comparing fit, hunter intensity, location, compensation and company sentiment, and preparing tailored applications.

## Current MVP

The current version is a static front-end prototype. It demonstrates the intended workflow and can be hosted immediately on GitHub Pages.

### What it shows

- Ranked job opportunities
- Fit score
- Hunter intensity
- Location and remote status
- Salary / OTE when known
- Company sentiment / rating placeholder
- Main pros and risks
- Application recommendation
- Suggested CV changes
- Cover-letter angle
- Application / follow-up states

## Owner IT/SaaS search (November 2026)

The owner account now has two separate discovery lanes:

- **Fresh ATS scan:** \`scanner/owner_ats.mjs\` reads public employer job-board APIs (Greenhouse and Ashby), not JobSpy. \`.github/workflows/scan-owner-ats.yml\` runs on weekdays and when the scanner is changed. It writes \`data/owner-ats-jobs.json\` with the current listed jobs, first-seen dates, source status, and new-since-last-scan count. A temporary API outage marks retained records "not rechecked" rather than claiming they are open.
- **Career Ops:** `careerops/portals.yml`, `careerops/export.mjs` and `.github/workflows/scan-careerops.yml` provide additional leads from Welcome to the Jungle, remote job boards (Himalayas, Remotive, Working Nomads, Jobicy, NoDesk, The Hub) and ~55 employer boards across Greenhouse, Ashby, Lever, Workable, SmartRecruiters, Recruitee, Teamtailor and Pinpoint: Tallinn employers, retail/ecommerce and product-data SaaS, hospitality tech, and employers hiring French-speaking or EMEA-remote account roles. Boards were verified against each public ATS API in November 2026. Postings up to 120 days old are kept, because employer boards list only open roles and evergreen roles stay open for months. Results are not independently guaranteed live.

Both feeds load into the **owner** Opportunities view, which deduplicates matching URLs and preserves the original job ID when available to retain local Yes/No decisions. The owner defaults to "Recently discovered". "Posting date" sorts only actual known posting dates; where absent, "Seen" is clearly labeled. The "New this week" and "Remote across Europe" ticks are optional.

### Search settings and applications

- **Search settings** is one panel on the Opportunities page: one tick per criterion, saved per profile in the browser. Unclear ads stay visible unless "Confirmed by the job ad" is ticked. Places, languages and industries are edited below the ticks and apply at once. Logic and tests: `scanner/matching.mjs`, `tests/matching.test.mjs`.
- The **Settings** page holds the rest: profiles, background, CV and LinkedIn text. The owner scan uses a fixed list of job titles in the scanners, so the owner sees no job title field.
- **Paste LinkedIn list** reads a list copied from LinkedIn, removes jobs already in Job Radar, sorts the rest with the ticks and adds the ones you keep. Nothing is fetched from LinkedIn and the jobs stay in the browser. Pasting an ad's text in the job panel runs the full checks. Logic and tests: `scanner/linkedin.mjs`, `tests/linkedin.test.mjs`.
- A warning appears under the page title when a scan is more than 30 hours old.
- **Apply for this job** copies one brief (ad, CV, gaps, writing rules) to paste into an assistant, offers a quick letter and CV, and reminds you to follow up 7 days after you log an application. Nothing is submitted automatically.
- Decisions are always kept in the browser. If the `GITHUB_TOKEN` in Vercel expires, the page says so instead of losing them.

### Requirement checks and filters

`scanner/requirements.mjs` reads each job ad and extracts neutral facts, each with the sentence it came from:

- work mode (remote / hybrid / on-site) and office days per week
- languages required or "a plus" (including ads written in German, Dutch, etc.)
- countries a candidate must live in
- likely industry
- hard requirements (years, people management, technical background, sales methods, domain experience)
- whether the role is renewal-led or new-business-led

The dashboard compares these facts with the active profile's **Requirement checks** settings, in the browser only, so no candidate data is committed. "Hide roles that…" filters remove roles that fail office-days, language, country, industry or gap checks; anything the ad leaves unclear stays visible as "Check". Each job shows where it was posted, and the details panel lists every check with its quote.

Career Ops does not store job-ad text, so `careerops/enrich-descriptions.mjs` reads each new posting once after the scan (ATS API first, then a read-only headless render), caches the text in `data/careerops-jobs.json`, and retries failures after three days. The export keeps only listings Career Ops accepted (`status: added`).

Germany-based remote roles are *discoverable*, not presumed eligible for someone living in Estonia. Country-limited remote vacancies receive a lower score until authorized hiring countries and language requirements are verified.

On GitHub Pages, **Refresh listings** only reloads published JSON. To initiate a new ATS collection, use the **Run fresh IT/SaaS scan on GitHub** link (requires appropriate GitHub permissions). No token is embedded in the static website.

All owner-only configuration lives in the scanner, \`careerops/\` and owner defaults inside \`index.html\`. Clément's public directory entry and profile-specific JobSpy scanner remain unchanged.

Job Board APIs are public interfaces for employer-hosted vacancies, but public access does not imply unrestricted commercial redistribution. Check each source's terms before selling or republishing feed data at scale.

## Run locally

No build process is required.

Open `index.html` directly in your browser, or run a local static server:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

## Publish with GitHub Pages

1. Create a GitHub repository, for example `job-radar`.
2. Push this folder to the repository's `main` branch.
3. In GitHub, open **Settings → Pages**.
4. Under **Build and deployment**, choose **GitHub Actions**.
5. Push to `main` again if necessary. The included workflow will publish the site.

The deployed URL will normally be:

`https://<github-username>.github.io/job-radar/`

## First push

```bash
git init
git add .
git commit -m "Initial Job Radar MVP"
git branch -M main
git remote add origin https://github.com/<username>/job-radar.git
git push -u origin main
```

## Planned production architecture

### Frontend

Move the static prototype to Next.js / React once the data layer is connected.

### Job ingestion

Use employer career pages and public ATS sources where possible:

- Greenhouse
- Ashby
- Lever
- Recruitee
- Workable
- Company career sites
- Manual job URL paste

Avoid brittle automated LinkedIn scraping.

### Database

Start with Supabase/Postgres for hosted persistence.

Suggested entities:

- `jobs`
- `companies`
- `applications`
- `cv_master`
- `cv_variants`
- `job_tailoring`
- `followups`

### Job scoring

Each job should be scored for:

- role fit
- seniority fit
- domain fit
- geography
- compensation
- hunter intensity
- pipeline support
- account-growth component
- company sentiment
- live vacancy confidence

### CV tailoring

Maintain one canonical CV plus a small number of base variants:

1. Strategic / Enterprise Account Management
2. Enterprise SaaS / Complex Solutions
3. Ecommerce / Retail / CX

For each job, generate only controlled changes:

- headline
- summary
- 1–3 bullet replacements
- emphasis / ordering
- cover letter
- application form answers

**Guardrail:** never invent experience, numbers, employers, achievements, technologies or responsibilities.

### Application workflow

Suggested stages:

`Saved → Review → Apply → Applied → Follow-up → Interview → Rejected / Offer / Closed`

Follow-up logic should surface applications that need a nudge after a configurable number of days.

## Security

Do not commit API keys or private CV data to a public repository.

Use environment variables and GitHub repository secrets for hosted integrations. `.env` files are ignored by default.

## Current status

GitHub-ready static MVP. Backend ingestion, persistence and AI tailoring are the next implementation phase.
