const serviceTerms=['linkfox','joompulse','zoodata','imiva','claw','sorftime','青虎','按次','积分','额度','付费接口','付费数据','付费服务'];
const runtimeTerms=['另计','模型','外部服务','外部工具','运行环境','平台服务','托管'];
const negativeKey=/无需\s*api\s*key|不需要\s*api\s*key/i;
const capabilityBase={
 '方法指导':[],
 '店铺操作':['write','publish'],
 '网页采集':['network','browser'],
 '数据查询':['network','credentials'],
 '文件处理':['filesystem:read'],
 '内容生成':['model'],
 '开发辅助':['execute'],
};
export const V2_FIELDS=['verification_level','availability','verification_evidence','verification_history','origin','permissions','charge'];

export function licensePolicy(value){
 const text=String(value||'').toUpperCase();
 if(/AGPL|GPL/.test(text))return 'strong_copyleft';
 if(/LGPL|MPL/.test(text))return 'weak_copyleft';
 if(/MIT|APACHE|BSD|ISC/.test(text))return 'permissive';
 if(/AFL/.test(text))return 'source_available';
 return 'unknown';
}

export function classifyCharge(value){
 const text=String(value||'').trim(),low=text.toLowerCase();
 if(!text)return {paid:'unknown',condition:'unknown',text};
 if(['免费','完全免费','0','无'].includes(low))return {paid:false,condition:'free',text};
 if(/无需\s*api\s*key|不需要\s*api\s*key/i.test(text)){
  if(runtimeTerms.some(term=>text.includes(term)))return {paid:false,condition:'skill_free_runtime_paid',text};
  return {paid:false,condition:'free',text};
 }
 if(serviceTerms.some(term=>low.includes(term)))return {paid:true,condition:'requires_paid_service',text};
 if(runtimeTerms.some(term=>text.includes(term)))return {paid:false,condition:'skill_free_runtime_paid',text};
 return {paid:'unknown',condition:'unknown',text};
}

export function derivePermissions(skill){
 const base=capabilityBase[String(skill.capability||'')];
 if(!base)return {permissions:[],permissions_confidence:'unknown'};
 const scopes=new Set(base),text=(skill.requirements||[]).join('；'),low=text.toLowerCase();
 let declared=false;
 const add=(values)=>{declared=true;for(const value of values)scopes.add(value)};
 if(!negativeKey.test(text)&&/api\s*key|apikey|密钥|授权|mcp/i.test(text))add(['network','credentials']);
 if(/浏览器|browser/i.test(text))add(['network','browser']);
 if(/写入|发布|上传|后台操作/.test(text))add(['write','publish']);
 if(/python|shell|脚本|命令行|\bcli\b|执行工具/i.test(text))add(['execute']);
 if(/本地文件|读取文件/.test(text))add(['filesystem:read']);
 const confidence=declared?'declared':'derived';
 const basis=`capability=${skill.capability||'unknown'}；requirements ${declared?'补充声明':'未补充'}`;
 return {permissions:[...scopes].map(scope=>({scope,confidence,basis})),permissions_confidence:confidence};
}

function validateRecord(record){
 if(!record||typeof record.id!=='string'||!record.id)throw Error('Invalid verification record id');
 if(!['source_checked','install_verified','business_tested'].includes(record.verification_level))throw Error(`Invalid verification_level: ${record.id}`);
 if(record.verification_level==='install_verified'){
  const x=record.verification_evidence?.install;
  if(!x||!Array.isArray(x.clients)||!x.clients.length||!x.version||!x.installed_at||!x.operator||!(x.evidence_url||x.evidence_path))throw Error(`install_verified requires complete install evidence: ${record.id}`);
 }
 if(record.verification_level==='business_tested'){
  const install=record.verification_evidence?.install,x=record.verification_evidence?.business;
  if(!install||!x||!x.scenario||!x.input_ref||!x.output_ref||!x.tested_at||!x.operator||!x.host)throw Error(`business_tested requires install and business evidence: ${record.id}`);
 }
 if(record.availability&&!['available','unavailable','deprecated'].includes(record.availability))throw Error(`Invalid availability: ${record.id}`);
 if(record.availability==='unavailable'&&!record.availability_evidence?.reason)throw Error(`unavailable requires reason: ${record.id}`);
}

export function buildV2Catalog(v1,verificationRecords=null){
 const records=verificationRecords?.records||[];
 const byId=new Map();
 for(const record of records){validateRecord(record);if(byId.has(record.id))throw Error(`Duplicate verification record: ${record.id}`);byId.set(record.id,record)}
 const skills=v1.skills.map(base=>{
  const {permissions,permissions_confidence}=derivePermissions(base);
  const charge=classifyCharge(base.cost);
  const record=byId.get(base.id);
  let verification_level='source_checked',availability='available',verification_evidence={install:null,business:null},availability_evidence=null;
  if(record){verification_level=record.verification_level;availability=record.availability||'available';verification_evidence=record.verification_evidence||verification_evidence;availability_evidence=record.availability_evidence||null;}
  const history=(record?.verification_history&&record.verification_history.length)
   ? record.verification_history
   : [{level:'source_checked',at:base.checked_at,by:'maintainer',evidence_url:base.source_url,note:'文件哈希与元信息校验'}];
  return {...base,
   tested:verification_level==='business_tested',
   verification_level,availability,origin:'third_party',
   verification_evidence,availability_evidence,verification_history:history,
   license_policy:licensePolicy(base.license),permissions,permissions_confidence,charge};
 });
 const dates=[v1.updated_at,verificationRecords?.updated_at].filter(Boolean).sort();
 return {version:2,updated_at:dates.at(-1)||v1.updated_at,coverage:v1.coverage,skills,collection:v1.collection};
}

export function projectV1(v2){
 const skills=v2.skills.map(skill=>{
  const out={...skill,tested:false,verification:'source-checked'};
  delete out.verification_level;delete out.availability;delete out.origin;delete out.verification_evidence;
  delete out.availability_evidence;delete out.verification_history;delete out.license_policy;
  delete out.permissions;delete out.permissions_confidence;delete out.charge;
  return out;
 });
 return {version:1,updated_at:v2.updated_at,coverage:v2.coverage,skills,collection:v2.collection};
}

export function validateV2(v2){
 if(v2?.version!==2||typeof v2.updated_at!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v2.updated_at)||!Array.isArray(v2.skills)||v2.skills.length===0)throw Error('Invalid v2 catalog');
 const ids=new Set();
 for(const item of v2.skills){
  if(ids.has(item.id))throw Error(`Duplicate id: ${item.id}`);ids.add(item.id);
  if(!['source_checked','install_verified','business_tested'].includes(item.verification_level))throw Error(`Invalid verification_level: ${item.id}`);
  if(!['available','unavailable','deprecated'].includes(item.availability))throw Error(`Invalid availability: ${item.id}`);
  if(item.tested!==(item.verification_level==='business_tested'))throw Error(`tested mismatch: ${item.id}`);
  if(item.origin!=='third_party')throw Error(`origin must be third_party: ${item.id}`);
  if(typeof item.license_policy!=='string'||!['permissive','weak_copyleft','strong_copyleft','source_available','unknown'].includes(item.license_policy))throw Error(`Invalid license_policy: ${item.id}`);
  if(!Array.isArray(item.permissions)||typeof item.permissions_confidence!=='string')throw Error(`Invalid permissions: ${item.id}`);
  if(!item.charge||!['true','false','unknown',true,false].includes(item.charge.paid)||typeof item.charge.condition!=='string')throw Error(`Invalid charge: ${item.id}`);
  if(item.verification_level==='install_verified'){
   const x=item.verification_evidence?.install;
   if(!x||!Array.isArray(x.clients)||!x.clients.length||!x.version||!x.installed_at||!x.operator||!(x.evidence_url||x.evidence_path))throw Error(`Missing install evidence: ${item.id}`);
  }
  if(item.verification_level==='business_tested'){
   const install=item.verification_evidence?.install,x=item.verification_evidence?.business;
   if(!install||!x||!x.scenario||!x.input_ref||!x.output_ref||!x.tested_at||!x.operator||!x.host)throw Error(`Missing business evidence: ${item.id}`);
  }
  if(item.availability==='unavailable'&&!item.availability_evidence?.reason)throw Error(`Missing unavailable reason: ${item.id}`);
 }
 return v2;
}
