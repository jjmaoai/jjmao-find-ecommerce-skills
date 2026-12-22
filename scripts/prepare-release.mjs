import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {buildV2Catalog} from './catalog-v2.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
export async function prepareRelease(root){
 const skill=path.join(root,'skills/jjmao-find-ecommerce-skills');
 const version=JSON.parse(await readFile(path.join(skill,'version.json'),'utf8')).version;
 const fingerprint=createHash('sha256');
 for(const name of ['SKILL.md','version.json','scripts/search.mjs','scripts/search-core.mjs','scripts/catalog-v2.mjs','scripts/updates.mjs','scripts/welcome.mjs','references/website.json','assets/ecommerce-skills.html']){
  let bytes=await readFile(path.join(skill,name));
  if(name==='assets/ecommerce-skills.html')bytes=Buffer.from(bytes.toString('utf8').replace(/\/\* JJMAO_CATALOG_START \*\/[\s\S]*?\/\* JJMAO_CATALOG_END \*\//,'/* JJMAO_CATALOG_START */null/* JJMAO_CATALOG_END */'));
  fingerprint.update(name+'\0'+bytes.length+'\0').update(bytes);
 }
 const skillSha=fingerprint.digest('hex');
 const v1Bytes=await readFile(path.join(root,'data/catalog.json')),v1=JSON.parse(v1Bytes);
 const releaseV1={schema_version:1,skill:'jjmao-find-ecommerce-skills',skill_version:version,skill_sha256:skillSha,catalog:{schema_version:1,updated_at:v1.updated_at,count:v1.skills.length,bytes:v1Bytes.length,sha256:hash(v1Bytes)}};
 let v2Bytes;
 try{v2Bytes=await readFile(path.join(root,'data/catalog-v2.json'))}
 catch{
  let records={records:[]};
  try{records=JSON.parse(await readFile(path.join(root,'data/verification-records.json'),'utf8'))}catch{}
  v2Bytes=Buffer.from(JSON.stringify(buildV2Catalog(v1,records),null,2)+'\n');
 }
 const v2=JSON.parse(v2Bytes);
 const releaseV2={schema_version:2,skill:'jjmao-find-ecommerce-skills',skill_version:version,skill_sha256:skillSha,catalog:{schema_version:2,updated_at:v2.updated_at,count:v2.skills.length,bytes:v2Bytes.length,sha256:hash(v2Bytes)}};
 const v1Text=JSON.stringify(releaseV1,null,2)+'\n',v2Text=JSON.stringify(releaseV2,null,2)+'\n';
 await writeFile(path.join(root,'data/updates.json'),v1Text);
 await writeFile(path.join(root,'data/updates-v2.json'),v2Text);
 await writeFile(path.join(skill,'references/release.json'),v2Text);
 return releaseV2;
}
