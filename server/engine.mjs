export function allQuestions(s){return s.sections.flatMap(x=>x.items).filter(q=>q.type!=='note');}
function valueAt(s,a,p){const q=allQuestions(s).find(q=>q.title.startsWith(p));return q?a[q.id]:undefined;}
export function majorSections(s){const count=s.code==='A'?6:7;return ['intro',...Array.from({length:count},(_,i)=>s.code+(i+1))];}
export function visibleQuestions(s,major,a={}){
 let ids=[];
 if(major==='intro')ids=['intro'];
 else if(s.code==='A'){
 const map={A1:['general'],A2:['experience'],A3:['demand'],A4:['fees'],A5:['gbr'],A6:['policy']};ids=[...(map[major]||[])];
 if(major==='A2'){const v=valueAt(s,a,'A2-1. 2026년 중');if(v==='예')ids.push('used');if(v==='아니오')ids.push('unused');}
 if(major==='A5'){const v=valueAt(s,a,'A5-1.');if(v==='알고 있고 이용한 경험이 있음')ids.push('gbrused');if(v==='알고 있지만 이용한 경험은 없음')ids.push('gbrunused');}
 }else{
 const map={B1:['general'],B2:['performance'],B3:['difficulties'],B4:['fees'],B5:['openlab'],B6:['gbr'],B7:['policy']};ids=[...(map[major]||[])];
 if(major==='B5'&&a.B_openlab_0==='개최 가능')ids.push('openlabdetails');
 if(major==='B4'){if(a.B_fees_4==='주요 애로사항 있음')ids.push('feedifficulties');ids.push('discount');if(a.B_discount_0==='가능')ids.push('discountrate');}
 if(major==='B7'){if(valueAt(s,a,'B7-2. 선택한 정책을')==='필요 조건 있음')ids.push('conditions');ids.push('opinion');}
 }
 return ids.flatMap(id=>s.sections.find(x=>x.id===id)?.items||[]).filter(q=>q.type!=='note'&&questionApplies(q,a));
}
export function questionApplies(q,a){
 if(q.id==='A_general_5')return a.A_general_4==='경북권';
 if(q.id==='A_fees_1')return a.A_fees_0==='신청 의향 없음';
 if(q.id==='B_fees_5')return a.B_fees_0==='조건부 참여';
 if(q.id==='B_fees_1')return a.B_fees_0==='불참';
 if(q.id==='B_performance_4')return Number(a.B_performance_3)>0;
 const otherRanks={A_used_7:['A_used_5','A_used_6'],A_used_11:['A_used_9','A_used_10'],B_difficulties_2:['B_difficulties_0','B_difficulties_1']};
 if(otherRanks[q.id])return otherRanks[q.id].some(id=>a[id]==='기타');
 const types={A_demand_4:'A_demand_3',A_demand_13:'A_demand_12',A_demand_22:'A_demand_21'};
 if(types[q.id])return a[types[q.id]]==='기타';
 return true;
}
export function rankChoices(s,q,a){if(!q.rank||!q.title.endsWith('2순위'))return q.choices||[];const first=allQuestions(s).find(x=>x.rank===q.rank&&x.title.endsWith('1순위'));return q.choices.filter(v=>v!==a[first?.id]);}
export function isEmpty(v){return v===undefined||v===null||(typeof v==='string'&&!v.trim())||(Array.isArray(v)&&!v.length);}
export function validateSection(s,major,a){
 const errors=[];const add=(q,msg)=>{if(!errors.some(e=>e.id===q.id))errors.push({id:q.id,message:msg});};
 const qs=visibleQuestions(s,major,a);
 for(const q of qs){const v=a[q.id];if(q.other&&a[q.id+'__other_selected']&&isEmpty(a[q.id+'__other']))add(q,'기타 내용을 입력해 주세요.');if(q.id==='B_general_9'&&Array.isArray(v)&&v.includes('등록 시스템 없음')&&v.length>1)add(q,'등록 시스템 없음은 단독으로 선택해 주세요.');if(q.required&&isEmpty(v)){add(q,'응답을 선택하거나 입력해 주세요.');continue;}if(isEmpty(v))continue;
 if(q.pattern&&!new RegExp(q.pattern).test(String(v)))add(q,q.error||'입력 형식을 확인해 주세요.');
 if(q.type==='grid'&&(!Array.isArray(v)||v.length!==q.rows.length||v.some(x=>!q.columns.includes(x))))add(q,'모든 평가 항목을 선택해 주세요.');
 if(['mc','list'].includes(q.type)){if(typeof v!=='string'||(!rankChoices(s,q,a).includes(v)&&!(q.other&&!isEmpty(a[q.id+'__other'])&&v===a[q.id+'__other'])))add(q,q.rank?'1순위와 다른 항목을 선택해 주세요.':'선택 항목을 확인해 주세요.');}
 if(q.type==='cb'&&(!Array.isArray(v)||new Set(v).size!==v.length||v.some(x=>typeof x!=='string'||isEmpty(x)||(!q.choices.includes(x)&&!(q.other&&!isEmpty(a[q.id+'__other'])&&x===a[q.id+'__other'])))))add(q,'선택 항목을 확인해 주세요.');
 }
 return errors;
}
export function collectAnswers(s,a){const out={};for(const major of majorSections(s))for(const q of visibleQuestions(s,major,a)){if(isEmpty(a[q.id]))continue;out[q.id]=a[q.id];if(a[q.id+'__other'])out[q.id+'__other']=a[q.id+'__other'];}return out;}

export function resetChoice(s,a,id){
 const out={...a},sections={A_experience_0:['used','unused'],A_gbr_0:['gbrused','gbrunused'],B_fees_4:['feedifficulties'],B_discount_0:['discountrate']};
 const ids=[id,...s.sections.filter(sec=>(sections[id]||[]).includes(sec.id)).flatMap(sec=>sec.items.map(q=>q.id))];
 for(const key of ids){delete out[key];delete out[key+'__other'];delete out[key+'__other_selected'];}
 return out;
}
