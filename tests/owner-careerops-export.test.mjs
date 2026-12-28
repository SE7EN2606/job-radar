import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const cols=['url','first_seen','portal','title','company','status','location','fingerprint','posted_at','trust_score','trust_flags','normalized_company','requisition_id','language','listing_key'];
function row(data){return cols.map(k=>data[k]||'').join('\t')}
test('Career Ops export includes Germany remote, rejects Berlin office and differentiates first seen from posting date',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'job-radar-export-'));
 try{
  fs.mkdirSync(path.join(tmp,'data'),{recursive:true});
  const rows=[
   {url:'https://example.com/remote-de',first_seen:'2026-11-17',portal:'ats',
    title:'Enterprise Account Executive',company:'Example Tech',status:'added',location:'Germany (Remote)',posted_at:''},
   {url:'https://example.com/office-de',first_seen:'2026-11-17',portal:'ats',
    title:'Enterprise Account Executive',company:'Example Tech',status:'added',location:'Berlin, Germany',posted_at:''},
   {url:'https://example.com/eu',first_seen:'2026-11-17',portal:'ats',
    title:'Strategic Account Manager',company:'Example Tech',status:'added',location:'Remote Europe',posted_at:'2026-11-16'}
  ];
  fs.writeFileSync(path.join(tmp,'data','scan-history.tsv'),cols.join('\t')+'\n'+rows.map(row).join('\n')+'\n');
  const output=path.join(tmp,'output.json');
  const res=spawnSync(process.execPath,['careerops/export.mjs',tmp,output],{encoding:'utf-8'});
  assert.equal(res.status,0,res.stderr);
  const d=JSON.parse(fs.readFileSync(output,'utf-8'));
  assert.equal(d.count,2);
  const de=d.jobs.find(x=>x.location==='Germany (Remote)');
  assert.ok(de);
  assert.equal(de.verificationStatus,'unverified');
  assert.equal(de.datePosted,'');
  assert.equal(de.firstSeenAt,'2026-11-17');
  assert.ok(de.fit>=40);
  const eu=d.jobs.find(x=>x.location==='Remote Europe');
  assert.equal(eu.datePosted,'2026-11-16');
  assert.equal(eu.firstSeenAt,'2026-11-17');
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});
test('Career Ops export keeps only accepted rows and carries over fetched descriptions',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'job-radar-export-'));
 try{
  fs.mkdirSync(path.join(tmp,'data'),{recursive:true});
  const today=new Date().toISOString().slice(0,10);
  const rows=[
   {url:'https://example.com/a',first_seen:today,portal:'wttj-api',title:'Account Manager',company:'A',status:'added',location:'Remote Europe'},
   {url:'https://example.com/b',first_seen:today,portal:'wttj-api',title:'Account Manager (Renewals)',company:'B',status:'skipped_title',location:'Remote Europe'},
   {url:'https://example.com/c',first_seen:today,portal:'wttj-api',title:'Account Manager',company:'C',status:'skipped_location',location:'Remote Europe'},
   {url:'https://example.com/d',first_seen:today,portal:'wttj-api',title:'Account Manager',company:'D',status:'skipped_age',location:'Remote Europe'}
  ];
  fs.writeFileSync(path.join(tmp,'data','scan-history.tsv'),cols.join('\t')+'\n'+rows.map(row).join('\n')+'\n');
  const output=path.join(tmp,'output.json');
  const text='Fluency in English and German is required. '.repeat(8);
  fs.writeFileSync(output,JSON.stringify({jobs:[{applyUrl:'https://example.com/a',description:text,descriptionStatus:'fetched',descriptionCheckedAt:'2026-11-19T00:00:00.000Z'}]}));
  const res=spawnSync(process.execPath,['careerops/export.mjs',tmp,output],{encoding:'utf-8'});
  assert.equal(res.status,0,res.stderr);
  const d=JSON.parse(fs.readFileSync(output,'utf-8'));
  assert.deepEqual(d.jobs.map(j=>j.company),['A']);
  assert.equal(d.jobs[0].description,text);
  assert.equal(d.jobs[0].descriptionStatus,'fetched');
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});
test('Career Ops export accepts Europe-wide and worldwide remote formats, not overseas remote',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'job-radar-export-'));
 try{
  fs.mkdirSync(path.join(tmp,'data'),{recursive:true});
  const today=new Date().toISOString().slice(0,10);
  const locs=['Home based - EMEA','Home based - Worldwide','EU/UK - Remote','Anywhere','Remote - US','Home Based - APAC','Estonia - Remote'];
  const rows=locs.map((location,i)=>({url:'https://example.com/'+i,first_seen:today,portal:'greenhouse-api',title:'Account Manager',company:'C'+i,status:'added',location}));
  fs.writeFileSync(path.join(tmp,'data','scan-history.tsv'),cols.join('\t')+'\n'+rows.map(row).join('\n')+'\n');
  const output=path.join(tmp,'output.json');
  const res=spawnSync(process.execPath,['careerops/export.mjs',tmp,output],{encoding:'utf-8'});
  assert.equal(res.status,0,res.stderr);
  const kept=JSON.parse(fs.readFileSync(output,'utf-8')).jobs.map(j=>j.location).sort();
  assert.deepEqual(kept,['Anywhere','EU/UK - Remote','Estonia - Remote','Home based - EMEA','Home based - Worldwide']);
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});
