import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildV2Catalog,projectV1,validateV2} from '../scripts/catalog-v2.mjs';
import {loadCatalog} from '../skills/jjmao-find-ecommerce-skills/scripts/updates.mjs';

const v1=JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url),'utf8'));
const v2=JSON.parse(readFileSync(new URL('../data/catalog-v2.json',import.meta.url),'utf8'));
const baseRecord=structuredClone(v2.skills[0]);
const hash=value=>createHash('sha256').update(value).digest('hex');

test('v2 canonical contains all v1 ids and conservative v1 projection matches',()=>{
 assert.equal(validateV2(v2).skills.length,245);
 assert.deepEqual(v2.skills.map(s=>s.id),v1.skills.map(s=>s.id));
 assert.deepEqual(projectV1(v2),v1);
 assert(v2.skills.every(s=>s.origin==='third_party'&&s.license_policy&&s.charge&&Array.isArray(s.permissions)));
});

test('complete install and business verification evidence is required',()=>{
 const install={clients:['codex'],version:'0.4.0',installed_at:'2026-12-22T21:00:00+08:00',operator:'科长',evidence_path:'evidence/install.json'};
 const business={scenario:'Mercado Libre 选品方法实测',input_ref:'input.md',output_ref:'output.md',result:'pass',tested_at:'2026-12-22T21:10:00+08:00',operator:'科长',host:'Codex'};
 const ok={schema_version:1,updated_at:'2026-12-22',records:[{id:baseRecord.id,verification_level:'business_tested',verification_evidence:{install,business},verification_history:[{level:'source_checked',at:baseRecord.checked_at,by:'maintainer'},{level:'install_verified',at:'2026-12-22',by:'科长'},{level:'business_tested',at:'2026-12-22',by:'科长'}]}]};
 const built=buildV2Catalog(v1,ok);const changed=built.skills.find(s=>s.id===baseRecord.id);
 assert.equal(changed.verification_level,'business_tested');assert.equal(changed.tested,true);assert.equal(changed.verification_history.length,3);
 const projected=projectV1(built).skills.find(s=>s.id===baseRecord.id);
 assert.equal(projected.tested,false);assert.equal(projected.verification,'source-checked');assert.equal(projected.verification_level,undefined);
 assert.throws(()=>buildV2Catalog(v1,{records:[{id:baseRecord.id,verification_level:'install_verified',verification_evidence:{}}]}),/install_verified requires/);
 assert.throws(()=>buildV2Catalog(v1,{records:[{id:baseRecord.id,verification_level:'business_tested',verification_evidence:{install}}]}),/business_tested requires/);
});

test('v2 client reads updates-v2 and can fall back to v1 manifest',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'jjmao-v2-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const skillRoot=path.join(dir,'skill'),cacheDir=path.join(dir,'cache');await mkdir(path.join(skillRoot,'references'),{recursive:true});
 const v2Text=readFileSync(new URL('../data/catalog-v2.json',import.meta.url),'utf8');
 const v1Text=readFileSync(new URL('../data/catalog.json',import.meta.url),'utf8');
 const rv2=JSON.parse(readFileSync(new URL('../data/updates-v2.json',import.meta.url),'utf8'));
 const rv1=JSON.parse(readFileSync(new URL('../data/updates.json',import.meta.url),'utf8'));
 await writeFile(path.join(skillRoot,'references/catalog.json'),v2Text);await writeFile(path.join(skillRoot,'references/release.json'),JSON.stringify(rv2));
 const calls=[];const fetcher=async(url)=>{calls.push(url);return new Response(JSON.stringify(url.endsWith('updates-v2.json')?rv2:rv1))};
 const first=await loadCatalog({skillRoot,cacheDir,fetcher,now:Date.now(),force:true});
 assert.equal(first.catalog.version,2);assert.equal(first.update.status,'checked');assert(calls[0].endsWith('data/updates-v2.json'));assert.equal(calls.length,1);
 const cache2=path.join(dir,'cache-fallback');
 const fallbackCalls=[];const fallbackFetcher=async(url)=>{fallbackCalls.push(url);if(url.endsWith('updates-v2.json'))return new Response('missing',{status:404});if(url.endsWith('updates.json'))return new Response(JSON.stringify(rv1));return new Response(v1Text)};
 const fallback=await loadCatalog({skillRoot,cacheDir:cache2,fetcher:fallbackFetcher,now:Date.now(),force:true});
 assert.equal(fallback.catalog.version,1);assert.equal(fallback.update.status,'checked');assert(fallbackCalls.some(url=>url.endsWith('updates-v2.json')));assert(fallbackCalls.some(url=>url.endsWith('data/catalog.json')));
});

test('page code reads verification level instead of hardcoded unverified detail',()=>{
 const app=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8');
 assert(app.includes("verificationLabels={source_checked"));
 assert(app.includes('${escape(verificationLabel(s))}'));
 assert(!app.includes('验证状态</dt><dd>来源已核对 · 业务未实测'));
});

test('v2 client downloads Pages data/catalog.json when remote v2 catalog changes',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'jjmao-v2-download-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const skillRoot=path.join(dir,'skill'),cacheDir=path.join(dir,'cache');await mkdir(path.join(skillRoot,'references'),{recursive:true});
 const localText=readFileSync(new URL('../data/catalog-v2.json',import.meta.url),'utf8'),localRelease=JSON.parse(readFileSync(new URL('../data/updates-v2.json',import.meta.url),'utf8'));
 await writeFile(path.join(skillRoot,'references/catalog.json'),localText);await writeFile(path.join(skillRoot,'references/release.json'),JSON.stringify(localRelease));
 const newer=JSON.parse(localText);newer.updated_at='2026-12-22';const newerText=JSON.stringify(newer,null,2)+'\n';
 const newerRelease={...localRelease,catalog:{...localRelease.catalog,updated_at:'2026-12-22',bytes:Buffer.byteLength(newerText),sha256:hash(newerText)}};
 const calls=[];const fetcher=async(url)=>{calls.push(url);return new Response(url.endsWith('updates-v2.json')?JSON.stringify(newerRelease):newerText)};
 const result=await loadCatalog({skillRoot,cacheDir,fetcher,now:Date.now(),force:true});
 assert.equal(result.update.status,'checked');assert.equal(result.update.catalog_updated,true);assert.equal(result.catalog.updated_at,'2026-12-22');assert(calls[1].endsWith('/data/catalog.json'));assert(calls[1].includes('github.io'));
});
