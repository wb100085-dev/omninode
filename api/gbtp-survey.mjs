const SCRIPT_URL='https://script.google.com/macros/s/AKfycbzcV2S3Q3SHdSdmDag0Lhwsvr0Ckb8FcAW6J8ovoBklCcxIqIJVib5CSRJx28Jnq_igpw/exec';
import {prepareSubmission,enqueueSubmission,QueueError} from '../server/queue.mjs';
const MAX_BYTES=512000;
function send(res,status,data){res.statusCode=status;res.end(JSON.stringify(data));}
async function readBody(req){
 if(req.body!==undefined){const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);if(Buffer.byteLength(raw)>MAX_BYTES)throw Error('large');return typeof req.body==='string'?JSON.parse(raw):req.body;}
 const chunks=[];let size=0;for await(const chunk of req){size+=Buffer.byteLength(chunk);if(size>MAX_BYTES)throw Error('large');chunks.push(Buffer.from(chunk));}return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function handleSurveyRequest(req,res,fetchImpl=fetch,options={}){
 res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return send(res,405,{error:'POST 요청만 지원합니다.'});}
 let body;
 try{
  const origin=req.headers?.origin,host=req.headers?.host;
  if(origin&&(!host||new URL(origin).host!==host))throw Error('origin');
  body=await readBody(req);
  if(!body||Array.isArray(body)||!['getSurveyBoot','submitSurvey'].includes(body.method))throw Error('method');
  if(body.method==='submitSurvey'&&(!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload)))throw Error('payload');
 }catch{return send(res,400,{error:'요청 형식 또는 입력 길이를 확인해 주세요.'});}
 try{
  if(body.method==='submitSurvey'&&!options.legacySubmit){
   const prepared=prepareSubmission(body.payload);
   const saved=await enqueueSubmission(prepared,options.queueConfig||{
    url:process.env.GBTP_SUPABASE_URL,key:process.env.GBTP_SUPABASE_PUBLISHABLE_KEY,token:process.env.GBTP_ENQUEUE_TOKEN
   },fetchImpl);
   return send(res,202,{...saved,responseId:saved.receiptId});
  }
  const isBoot=body.method==='getSurveyBoot';
  const upstream=await fetchImpl(isBoot?SCRIPT_URL+'?action=boot':SCRIPT_URL,{method:isBoot?'GET':'POST',headers:isBoot?{'Accept':'application/json'}:{'Content-Type':'text/plain; charset=utf-8','Accept':'application/json'},...(isBoot?{}:{body:JSON.stringify(body.payload)}),redirect:'follow',signal:AbortSignal.timeout(55000)});
  if(!upstream.ok)throw Error('upstream');
  const result=await upstream.json();
  if(result?.ok===false&&typeof result.error==='string')return send(res,400,{error:result.error});
  if(result?.ok!==true||!result.data|| (isBoot?(!Array.isArray(result.data.surveys)||typeof result.data.preview!=='boolean'):typeof result.data.responseId!=='string'))throw Error('shape');
  return send(res,200,result.data);
 }catch(e){if(e instanceof QueueError)return send(res,e.status,{error:e.message});return send(res,503,{error:'설문 서버에 연결하지 못했습니다. 입력 내용을 유지한 채 잠시 후 다시 시도해 주세요.'});}
}
export default function handler(req,res){return handleSurveyRequest(req,res);}
