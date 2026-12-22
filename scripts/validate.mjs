import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {installationCommand} from '../src/search.mjs';
import {validateV2,projectV1} from './catalog-v2.mjs';

function validateV1(d){
 assert(d.version===1&&Array.isArray(d.skills)&&d.skills.length>0);
 const ids=new Set();
 for(const s of d.skills){
  assert(!ids.has(s.id),'Duplicate '+s.id);ids.add(s.id);
  for(const k of ['name','title','category','repo','source_commit','source_url','license','checked_at','limitations','capability'])assert(typeof s[k]==='string'&&s[k],s.id+': '+k);
  assert(/^[a-f0-9]{40}$/.test(s.source_commit));
  assert(new URL(s.source_url).hostname==='github.com');
  assert(s.source_url.includes(s.source_commit));
  assert(s.platforms.length>0);
  assert.equal(s.tested,false,'v1 projection must stay conservatively untested');
  installationCommand(s);
 }
 return ids;
}

const v1=JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url)));
const v2=validateV2(JSON.parse(readFileSync(new URL('../data/catalog-v2.json',import.meta.url))));
const ids=validateV1(v1);
assert.equal(v2.skills.length,v1.skills.length,'v1 and v2 must keep the same number of entries');
assert.deepEqual(v2.skills.map(s=>s.id),v1.skills.map(s=>s.id),'v1 projection must keep all ids in order');
assert.deepEqual(projectV1(v2),v1,'v1 must equal the conservative projection of v2');
const counts={source_checked:0,install_verified:0,business_tested:0};
for(const s of v2.skills)counts[s.verification_level]++;
console.log(`Validated ${ids.size} unique v1 records and ${v2.skills.length} v2 records (${JSON.stringify(counts)}).`);
