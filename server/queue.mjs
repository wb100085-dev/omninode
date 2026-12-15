import crypto from 'node:crypto';
import schema from './schema.json' with {type:'json'};
import {allQuestions,majorSections,validateSection,collectAnswers} from './engine.mjs';
const schemaHash=crypto.createHash('sha256').update(JSON.stringify(schema.map(s=>s.sections.flatMap(sec=>sec.items)))).digest('hex');
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
export class QueueError extends Error {constructor(message,status=400){super(message);this.status=status;}}
export function prepareSubmission(payload,{now=Date.now()}={}){
 if(!payload||!['A','B'].includes(payload.code)||typeof payload.requestId!=='string'||!/^\d{13}-[a-f0-9-]{36}$/i.test(payload.requestId)||!payload.answers||Array.isArray(payload.answers)||typeof payload.answers!=='object')
  throw new QueueError('요청 형식을 확인해 주세요.');
 const requestedAt=Number(payload.requestId.slice(0,13));
 if(now-requestedAt>86400000||requestedAt>now+300000)throw new QueueError('설문 입력 유효시간이 지났습니다. 조사기관에 문의하거나 새 설문을 시작해 주세요.');
 const s=schema.find(s=>s.code===payload.code),a=payload.answers;
 if(JSON.stringify(a).length>100000)throw new QueueError('응답 길이가 너무 깁니다.');
 for(const q of allQuestions(s)){
  const v=a[q.id];if(v===undefined)continue;
  if(['text','paragraph'].includes(q.type)&&(typeof v!=='string'||v.length>(q.type==='paragraph'?20000:10000)))throw new QueueError('입력 길이 또는 형식을 확인해 주세요.');
  if(['cb','grid'].includes(q.type)&&(!Array.isArray(v)||v.some(x=>typeof x!=='string')))throw new QueueError('선택 형식을 확인해 주세요.');
  const other=a[q.id+'__other'];if(other!==undefined&&(typeof other!=='string'||other.length>2000))throw new QueueError('기타 응답 길이를 확인해 주세요.');
 }
 if(a[s.code+'_intro_0']!=='개인정보 수집·이용에 동의함')throw new QueueError('개인정보 수집·이용 동의가 필요합니다.');
 const errors=majorSections(s).flatMap(m=>validateSection(s,m,a));
 if(errors.length)throw new QueueError('필수 응답과 입력 형식을 확인해 주세요. '+errors[0].message);
 const answers=canonical(collectAnswers(s,a));
 const hash=crypto.createHash('sha256').update(JSON.stringify([s.code,answers,schemaHash])).digest('hex');
 return {code:s.code,requestId:payload.requestId,answers,hash,schemaHash};
}
export async function enqueueSubmission(prepared,config,fetchImpl=fetch){
 if(!config?.url||!config.key||!config.token)throw new QueueError('설문 접수 저장소 설정을 확인하고 있습니다. 잠시 후 다시 시도해 주세요.',503);
 try{
  const response=await fetchImpl(config.url+'/rest/v1/rpc/gbtp_queue_api',{method:'POST',headers:{apikey:config.key,'Content-Type':'application/json'},body:JSON.stringify({p_token:config.token,p_op:'enqueue',p_payload:prepared}),signal:AbortSignal.timeout(12000)});
  const data=await response.json();
  if(!response.ok){
   if(data?.message==='receipt_conflict')throw new QueueError('동일한 접수번호로 다른 응답을 제출할 수 없습니다. 조사기관에 문의해 주세요.');
   if(data?.message==='survey_closed')throw new QueueError('응답 접수가 마감되었거나 일시 중지되었습니다.');
   if(data?.message==='retention_expired')throw new QueueError('이번 설문 접수 및 보관 기간이 종료되었습니다.');
   throw Error('storage');
  }
  if(data?.receiptId!==prepared.requestId||data.status!=='accepted')throw Error('receipt');
  return data;
 }catch(e){if(e instanceof QueueError)throw e;throw new QueueError('응답 저장을 확인하지 못했습니다. 입력 내용을 유지한 채 다시 제출해 주세요. 같은 접수번호로 중복 접수되지 않습니다.',503);}
}
