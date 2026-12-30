import { chromium } from 'playwright';
const now=new Date(),days=d=>new Date(now.getTime()-d*86400000).toISOString();
const jobs=[
 {id:'ownerats-testgermany',company:'Mock IT Germany',title:'Enterprise Account Executive',location:'Remote - Germany',industry:'Cloud SaaS',
  fit:85,type:'scanned ae it-sales remote',source:'owner-public-ats',sourceDisplay:'Employer ATS · greenhouse',
  verificationStatus:'listed-at-source',datePosted:'',firstSeenAt:days(0),lastSeenAt:days(0),locationCategory:'country-limited-remote',
  sourceUrl:'https://job-boards.greenhouse.io/mock/jobs/101',applyUrl:'https://job-boards.greenhouse.io/mock/jobs/101'},
 {id:'ownerats-testfrance',company:'Mock IT France',title:'Strategic Account Manager',location:'Paris, France',industry:'Cloud SaaS',
  fit:89,type:'scanned growth it-sales',source:'owner-public-ats',sourceDisplay:'Employer ATS · greenhouse',
  verificationStatus:'listed-at-source',datePosted:days(0),firstSeenAt:days(9),lastSeenAt:days(0),locationCategory:'eligible-office',
  sourceUrl:'https://job-boards.greenhouse.io/mock/jobs/102',applyUrl:'https://job-boards.greenhouse.io/mock/jobs/102'},
 {id:'ownerats-testeu',company:'Mock IT Europe',title:'Enterprise Account Director',location:'Remote Europe',industry:'Cloud SaaS',
  fit:90,type:'scanned growth it-sales remote',source:'owner-public-ats',sourceDisplay:'Employer ATS · ashby',
  verificationStatus:'listed-at-source',datePosted:days(1),firstSeenAt:days(2),lastSeenAt:days(0),locationCategory:'europe-remote',
  sourceUrl:'https://jobs.ashbyhq.com/mock/103',applyUrl:'https://jobs.ashbyhq.com/mock/103'}
];
const payload=(entries)=>({source:'owner-public-ats',generatedAt:new Date().toISOString(),count:entries.length,newCount:2,sourcesChecked:3,sourcesSucceeded:3,jobs:entries,errors:[]});
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));
 await page.route('**/data/careerops-jobs.json*',route=>route.fulfill({status:200,contentType:'application/json',
  body:JSON.stringify({source:'career-ops',generatedAt:days(1),count:1,jobs:[{
    id:'careerops-duplicate',title:'Enterprise Account Executive',company:'Mock IT Germany',
    location:'Remote - Germany',fit:40,type:'scanned ae',source:'career-ops',
    sourceUrl:'https://job-boards.greenhouse.io/mock/jobs/101',applyUrl:'https://job-boards.greenhouse.io/mock/jobs/101',datePosted:''}]})}));
 const overseas=[
  {...jobs[2],id:'ownerats-testus',company:'Mock IT USA',location:'Remote - United States',
   applyUrl:'https://jobs.ashbyhq.com/mock/201',sourceUrl:'https://jobs.ashbyhq.com/mock/201'},
  {...jobs[2],id:'ownerats-testasia',company:'Mock IT Asia',location:'Remote - Singapore / Asia',
   applyUrl:'https://jobs.ashbyhq.com/mock/202',sourceUrl:'https://jobs.ashbyhq.com/mock/202'},
  {...jobs[2],id:'ownerats-testanywhere',company:'Mock IT Anywhere',location:'Remote - Global',
   applyUrl:'https://jobs.ashbyhq.com/mock/203',sourceUrl:'https://jobs.ashbyhq.com/mock/203'}
 ];
 let currentJobs=[...jobs,...overseas];
 await page.route('**/data/owner-ats-jobs.json*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload(currentJobs))}));
 await page.goto('http://127.0.0.1:8765/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#scanMeta')?.textContent.includes('from employer boards'));
 await page.waitForFunction(()=>typeof reqLib==='object'&&reqLib!==null);
 // Requirement filters: an office-only Paris role fails "office days outside Tallinn" and is hidden, with a count.
 await page.locator('#jobSearch').fill('Mock IT');
 await page.waitForFunction(()=>document.querySelector('#hfWork')?.checked===true);
 await page.waitForFunction(()=>![...document.querySelectorAll('#jobs .row.data')].some(x=>x.textContent.includes('Mock IT France')));
 const hfStatus=await page.locator('#hardFilterStatus').textContent();
 if(!/1 office days/.test(hfStatus))throw Error('Hard filter status should count the hidden Paris role: '+hfStatus);
 const franceCheck=await page.evaluate(()=>jobCheck(allProfileJobs().find(j=>j.id==='ownerats-testfrance')).result.hard.work);
 if(franceCheck!=='fail')throw Error('Paris office role should fail the Tallinn work-mode check');
 if(!(await page.locator('#jobs .row.data').first().locator('.source-column').textContent()).trim())throw Error('Posting site missing');
 // The move tick adds the Paris office role (a country he would move to), and is remembered.
 await page.locator('#hfMove').check();
 await page.waitForFunction(()=>[...document.querySelectorAll('#jobs .row.data')].some(x=>x.textContent.includes('Mock IT France')));
 await page.evaluate(()=>loadHardFilters());
 if(!await page.locator('#hfMove').isChecked())throw Error('Tick not remembered');
 await page.locator('#hfMove').uncheck();
 await page.waitForFunction(()=>![...document.querySelectorAll('#jobs .row.data')].some(x=>x.textContent.includes('Mock IT France')));
 // Review must be fully visible inside its row, at every width.
 for(const width of [1680,1440,1280,1120,900,390]){
  await page.setViewportSize({width,height:900});
  const bad=await page.evaluate(()=>{const t=document.querySelector('#jobs').getBoundingClientRect();
   if(document.documentElement.scrollWidth>innerWidth)return 'page scrolls sideways';
   for(const r of document.querySelectorAll('#jobs .row.data')){const b=r.querySelector('.c-act button'),x=b.getBoundingClientRect(),o=r.getBoundingClientRect();
    if(x.left<o.left||x.right>Math.min(o.right,t.right)||x.top<o.top||x.bottom>o.bottom||b.scrollWidth>b.clientWidth)return 'Review button cut off'}return ''});
  if(bad)throw Error(bad+' at '+width);
 }
 await page.setViewportSize({width:1440,height:900});
 // Editing a search field applies at once: with Paris as an office city, the Paris role returns.
 await page.locator('#searchEdit summary').click();
 if(await page.locator('#pRoles').isVisible())throw Error('Owner job titles have no effect and must not be offered');
 await page.locator('#pOnsiteCities').fill('Tallinn; Paris');await page.locator('#pOnsiteCities').blur();
 await page.waitForFunction(()=>[...document.querySelectorAll('#jobs .row.data')].some(x=>x.textContent.includes('Mock IT France'))&&document.querySelector('#hfWorkLabel').textContent.includes('Tallinn, Paris'));
 await page.locator('#pOnsiteCities').fill('Tallinn');await page.locator('#pOnsiteCities').blur();
 // The former Strict level becomes two ticks.
 const strict=await page.evaluate(()=>{const k=hardFilterStorageKey(),old=localStorage.getItem(k);localStorage.setItem(k,'{"work":true}');localStorage.setItem('jobRadarMatchMode_owner','strict');loadHardFilters();const f=activeHardFilters();localStorage.removeItem('jobRadarMatchMode_owner');localStorage.setItem(k,old);loadHardFilters();return f});
 if(!strict.confirmed||!strict.gaps||strict.move)throw Error('Strict level not carried over');
 const brief=await page.evaluate(()=>{const j=allProfileJobs().find(x=>x.id==='ownerats-testeu');return matchLib.applicationBrief(j,jobCheck(j).result,cvForBrief(),'')});
 if(!brief.includes('Productsup')&&!brief.includes('ProductsUp'))throw Error('Brief is missing the CV');
 // Contact details live in the browser profile only: in the PDF, never in the brief or the page source.
 const contact=await page.evaluate(async()=>{
  const before=getPdfContact(),p=profile();p.contactEmail='mock@example.com';p.contactPhone='+000 111 222';
  const j=allProfileJobs().find(x=>x.id==='ownerats-testeu');
  const out={before,after:getPdfContact(),cv:ownerCvText(),share:JSON.stringify(publicSearchProfile()),brief:matchLib.applicationBrief(j,jobCheck(j).result,cvForBrief(),'')};
  delete p.contactEmail;delete p.contactPhone;out.source=await (await fetch('/index.html')).text();return out});
 if(contact.before.email||contact.before.phone)throw Error('Contact details must not ship with the page');
 if(contact.after.email!=='mock@example.com'||contact.cv.length<2000)throw Error('Contact fields broke the CV');
 for(const k of ['cv','share','brief'])if(contact[k].includes('mock@example.com')||contact[k].includes('+000 111 222'))throw Error('Contact details leaked into '+k);
 if(/[\w.]+@(?:icloud|gmail|outlook|hotmail)\.\w+/.test(contact.source))throw Error('Personal email in the page source');
 // An expired token keeps the decision and explains itself instead of an alert.
 await page.route('**/api/state',route=>route.request().method()==='POST'?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'token_expired',error:'Token no longer valid'})}):route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({hidden:[],applied:[]})}));
 await page.evaluate(()=>persistState('hide','ownerats-testeu'));
 await page.waitForFunction(()=>!document.querySelector('#syncNotice').hidden&&document.querySelector('#syncNotice').textContent.includes('GITHUB_TOKEN'));
 if(!await page.evaluate(()=>isHidden(allProfileJobs().find(x=>x.id==='ownerats-testeu'))))throw Error('Decision lost when the server refused it');
 await page.evaluate(()=>persistState('unhide','ownerats-testeu'));
 console.log('PASS search ticks, Review button, search fields, application brief, expired token');
 // The remaining checks cover other features, so switch the requirement filters off.
 await page.evaluate(()=>{for(const [id] of HARD_FILTERS)document.getElementById(id).checked=false;onHardFilterChange()});
 await page.locator('#jobSearch').fill('');
 console.log('PASS requirement filters hide office-only roles and report counts');
 const facts=await page.evaluate(()=>({
  active:activeProfileId,mode:sortBy.value,roles:profile().roles,
  matches:filteredJobs().filter(j=>j.company.startsWith('Mock IT')).map(j=>({id:j.id,company:j.company,fit:practicalFit(j)})),
  queue:matchingQueue().filter(j=>j.company.startsWith('Mock IT')).map(j=>j.company),
  meta:scanMeta.textContent
 }));
 if(facts.active!=='owner')throw Error('owner profile not active');
 if(!facts.roles.includes('Enterprise Account Executive')||!facts.roles.includes('IT Sales Executive'))throw Error('Owner roles not expanded');
 if(facts.mode!=='newest')throw Error('Default sort not recently discovered');
 if(facts.matches.length!==3)throw Error('Expected 3 jobs with deduplicated original '+JSON.stringify(facts.matches));
 if(facts.matches.find(x=>x.company==='Mock IT Germany')?.fit>66)throw Error('Germany remote eligibility cap missing');
 if(facts.queue.some(c=>/USA|Asia|Anywhere/.test(c)))throw Error('Overseas job leaked into Job Matching');
 const noOverseas=await page.evaluate(()=>['Mock IT USA','Mock IT Asia','Mock IT Anywhere'].every(c=>!filteredJobs().some(j=>j.company===c)));
 if(!noOverseas)throw Error('Overseas/unknown remote job leaked into owner list');
 await page.locator('#jobSearch').fill('Mock IT');
 await page.waitForFunction(()=>document.querySelectorAll('#jobs .row.data').length===3);
 const src=await page.locator('#jobs .row.data').filter({hasText:'Mock IT Europe'}).locator('.source-column').textContent();
 if(!src.includes('Ashby')||!src.includes('Direct employer feed'))throw Error('Posting source and discovery method not identified: '+src);
 const sourceLink=await page.locator('#jobs .row.data').filter({hasText:'Mock IT Europe'}).locator('.source-column a').getAttribute('href');
 if(sourceLink!=='https://jobs.ashbyhq.com/mock/103')throw Error('Source link does not lead to original advert');
 const first=async()=>page.locator('#jobs .row.data').first().textContent();
 if(!(await first()).includes('Mock IT Germany'))throw Error('Discovery sort newest should be Germany');
 await page.locator('#sortBy').selectOption('posted-newest');
 if(!(await first()).includes('Mock IT France'))throw Error('Posting sort should prefer actual recent posted date');
 const label=await page.locator('#jobs .row.data').filter({hasText:'Mock IT Germany'}).textContent();
 if(!label.includes('Seen'))throw Error('Unknown posting date must display first seen as seen, not posted');
 await page.locator('#sortBy').selectOption('newest');
 await page.locator('#newThisWeek').check();
 await page.waitForFunction(()=>document.querySelectorAll('#jobs .row.data').length===2);
 await page.locator('#newThisWeek').uncheck();
 // In-memory owner listing refresh must accept newly published jobs.
 currentJobs=[...jobs,{...jobs[2],id:'ownerats-testnew',company:'Mock IT New',title:'Commercial Account Executive',
  applyUrl:'https://jobs.ashbyhq.com/mock/104',sourceUrl:'https://jobs.ashbyhq.com/mock/104',firstSeenAt:new Date().toISOString()}];
 await page.evaluate(async()=>{await loadScannedJobs();updateStats();renderCurrent()});
 await page.waitForFunction(()=>[...document.querySelectorAll('#jobs .row.data')].some(x=>x.textContent.includes('Mock IT New')));
 // A broad search should render just the first 100 results and keep sorting server-independent.
 currentJobs=[
  ...jobs,
  ...Array.from({length:108},(_,i)=>({
   ...jobs[2],id:'ownerats-pagination-'+i,company:'Mock IT Pagination '+i,
   title:'Enterprise Account Executive',
   applyUrl:'https://jobs.ashbyhq.com/mock/pagination-'+i,
   sourceUrl:'https://jobs.ashbyhq.com/mock/pagination-'+i,
   firstSeenAt:days(0),datePosted:''
  }))
 ];
 await page.evaluate(async()=>{await loadScannedJobs();resetJobPage();renderCurrent()});
 await page.waitForFunction(()=>document.querySelectorAll('#jobs .row.data').length===100);
 if(!(await page.locator('#jobLoadMore').isVisible()))throw Error('Show more not available for broad job list');
 await page.locator('#selectAll').check();
 const selectedCount=await page.evaluate(()=>selectedJobs.size);
 if(selectedCount!==100)throw Error('Select all selected '+selectedCount+' rather than current page of 100');
 await page.evaluate(()=>clearSelection());
 await page.locator('#jobLoadMore button').click();
 await page.waitForFunction(()=>document.querySelectorAll('#jobs .row.data').length===111);
 await page.locator('#jobSourceFilter').selectOption('fresh');
 await page.waitForFunction(()=>document.querySelectorAll('#jobs .row.data').length===100);
 const clean=await page.evaluate(()=>filteredJobs().every(j=>j.source==='owner-public-ats'||j.id.startsWith('ownerats-')));
 if(!clean)throw Error('Fresh ATS filter included historical sources');
 console.log('PASS pagination, page-scoped bulk selection, source filters');

  // A pasted LinkedIn list: known jobs are recognised, new ones are added and checked once the ad is pasted.
 const known=await page.evaluate(()=>{const j=filteredJobs()[0];return [j.title+j.title,j.company,j.location].join('\n')});
 const list=known+'\nStrategic Account ManagerStrategic Account Manager\nPaste Test GmbH\nMunich (Remote)\nPosted 2 days ago\nPlumberPlumber\nPipes Ltd\nParis (Remote)';
 const paste=async()=>{await page.locator('#pasteListButton').click();await page.locator('#pasteListText').fill(list);await page.locator('#pasteListGo').click();return (await page.locator('#pasteListResults').innerText())};
 let groups=await paste();
 for(const t of ['fits your ticks (1)','Other kinds of job (1)','Already in Job Radar (1)'])if(!groups.includes(t))throw Error('Pasted list wrongly sorted, missing: '+t+' in '+groups);
 await page.locator('#pasteListGo').click();
 const added=await page.evaluate(()=>filteredJobs().map(j=>[j.company,practicalFit(j)]));
 if(added.length!==1||added[0][0]!=='Paste Test GmbH'||added[0][1]>66)throw Error('Pasted job not added or scored too high: '+JSON.stringify(added));
 groups=await paste();
 if(!groups.includes('Already in Job Radar (2)'))throw Error('Pasting twice created a duplicate');
 await page.locator('#pasteListDialog [aria-label="Close"]').click();
 await page.evaluate(()=>openDrawer(filteredJobs()[0].id));
 await page.locator('#adText').fill('This is a hybrid role with 3 days per week in our Munich office. '.repeat(5));
 await page.locator('#adTextSection button').click();
 const read=await page.evaluate(()=>({tick:document.getElementById('hfWork').checked,work:jobCheck(allProfileJobs().find(j=>j.id===activeJobId)).result.hard.work,status:document.getElementById('adTextStatus').textContent}));
 if(read.work!=='fail'||read.tick!==read.status.includes('office days'))throw Error('Pasted ad text was not checked: '+JSON.stringify(read));
 await page.evaluate(()=>closeDrawer());
 console.log('PASS pasted LinkedIn list: sorting, duplicates, score cap, ad text check');

  // Existing profile's data remains isolated.
 await page.locator('#topProfileSelect').selectOption('local-mw24lfrk-mu765');
 await page.waitForFunction(()=>document.querySelector('#topProfileSelect')?.value==='local-mw24lfrk-mu765');
 const other=await page.evaluate(()=>allProfileJobs().some(j=>j.company.startsWith('Mock IT')));
 if(other)throw Error('Owner ATS jobs leaked into Clément profile');
 if(await page.evaluate(()=>allProfileJobs().some(j=>j.company==='Paste Test GmbH')))throw Error('Pasted jobs leaked into another profile');
 if(errs.length)throw Error('Page JS errors: '+errs.join(' | '));
 console.log('PASS owner IT roles, ATS ingestion, cross-feed dedup, Germany remote, new/posted sorting, refresh, profile isolation');
}finally{await browser.close()}
