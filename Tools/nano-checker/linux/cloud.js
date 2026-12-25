// Only in the claude.ai copy (cloud.py): the page's own files + database instead of serve.py, Claude's dictation instead of the browser's.
const jsonFile=async n=>{const r=await fetch(n);if(!r.ok)throw Error('A part of this page could not be loaded ('+r.status+'). Reload the page.');return r.json()}
const keep=(m,k,f)=>{if(!m.has(k)){const p=f();m.set(k,p);p.catch(()=>m.delete(k))}return m.get(k)}
const shards=new Map,packs=new Map,num=n=>String(n).padStart(3,'0')
let all=new Map,db=null
const limit=(p,s,t)=>Promise.race([p,new Promise((_,f)=>setTimeout(()=>f(Error(t)),s*1000))])
const asError=e=>e instanceof Error?e:Error(e?.code==='quota_exceeded'?'The storage is full. Tell Claude.':'Your checks cannot be reached right now'+(e?.code?' ('+e.code+')':'')+'.')
const resultOf=async(r,v)=>{const p=r.results?.[v||r.version];return p?(await keep(shards,p[0],()=>jsonFile(`results-${num(p[0])}.json`)))[p[1]]:null}
const docOf=async i=>{const s=await limit(db.doc('checks/'+i).get(),20,'Your checks cannot be reached right now.');return s.exists?s.data():null}
const short=c=>({marks:c.marks.length,right:c.right,listened:c.listened})
const stamp=()=>{const d=new Date;return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,19).replace('T',' ')}
async function CLOUD(u,o){try{return await answer(new URL(u,'http://x'),o)}catch(e){throw asError(e)}}
async function answer(u,o){const i=u.searchParams.get('id'),r=all.get(i)
 if(u.pathname==='/list'){const [list,surahs,d]=await Promise.all([jsonFile('list.json'),jsonFile('surahs.json'),limit(claude.use('db'),75,'Your checks cannot be reached. Open this page while signed in to Claude, then reload it.')])
  if(!d)throw Error('Your checks cannot be reached. Open this page while signed in to Claude, then reload it.');db=d;all=new Map(list.map(r=>[r.id,r]))
  // two queries: one answers with 1,000 at most
  for(const h of [true,false]){const q=await limit(db.collection('checks').where('holdout','==',h).limit(1000).get(),30,'Your saved checks could not be read. Reload the page.');for(const s of q.docs){const x=all.get(s.id);if(x)x.check=short(s.data())}}
  return{recordings:list,surahs}}
 if(!r)throw Error('This recording is not known.')
 if(u.pathname==='/open'){const [c,result]=await Promise.all([docOf(i),resultOf(r)]);return{result,check:c&&{...structuredClone(c),judged:await resultOf(r,c.version)}}}
 if(u.pathname==='/check'){const b=JSON.parse(o.body),old=await docOf(i)
  if(old&&old.rev>b.rev){const e=Error('This recording was changed in another window. Reload this page to go on.');e.status=409;throw e}
  const now=stamp();await limit(db.doc('checks/'+i).set({title:r.title,holdout:r.holdout,rev:b.rev+1,started:old?old.started:now,saved:now,version:b.version,right:b.right,listened:b.listened,marks:b.marks}),20,'Your checks cannot be reached right now.');return{rev:b.rev+1}}
 if(u.pathname==='/renew'){const c=await docOf(i);if(c){await db.doc(`older/${i}-${Date.now()}`).set(structuredClone(c));await db.doc('checks/'+i).delete()}return{}}
 throw Error('unknown '+u.pathname)}

// ---- sound: many recordings in one file, cut out here
let soundReady=Promise.resolve(),blobUrl=''
function sound(r,still){const a=document.getElementById('a');a.removeAttribute('src');a.load();if(!r.sound)return
 const [n,at,len]=r.sound;soundReady=keep(packs,n,async()=>{const x=await fetch(`sound-${num(n)}.ogg`);if(!x.ok)throw Error('sound '+x.status);return x.arrayBuffer()}).then(b=>{if(!still())throw Object.assign(Error(),{name:'AbortError'})
  if(blobUrl)URL.revokeObjectURL(blobUrl);a.src=blobUrl=URL.createObjectURL(new Blob([b.slice(at,at+len)],{type:'audio/ogg; codecs=opus'}));setSpeed(speed)
  for(const k of packs.keys())if(packs.size>6&&k!==n)packs.delete(k)});soundReady.catch(e=>{if(e.name!=='AbortError'&&still())warnAudio()})}

// ---- speaking: Claude's dictation behind the face of the browser's own recognition, which the page is written for
let dictation=null,talk=null
class Recognition{start(){if(!dictation)throw Error();talk=this;this.done=[];this.now='';this.ended=false
  dictation.start({language:this.lang}).catch(e=>this.end(e.code))}
 stop(){this.stopped=true;dictation.stop().catch(()=>{}).then(()=>this.end('stopped'))}
 tell(){this.onresult?.({results:[...this.done.map(t=>Object.assign([{transcript:t}],{isFinal:true})),...(this.now?[Object.assign([{transcript:this.now}],{isFinal:false})]:[])]})}
 end(why){if(this.ended)return;this.ended=true;if(!this.stopped||why!=='stopped')this.onerror?.({error:{unavailable:'language-not-supported',not_granted:'not-allowed'}[why]||why||'upstream_error'});this.onend?.()}}
window.SpeechRecognition=Recognition
addEventListener('DOMContentLoaded',async()=>{Object.assign(ERR,{'not-allowed':'Speaking is not allowed for this page. Allow it in the page\'s Permissions menu, or type.','language-not-supported':'Claude cannot turn this language into text here. Choose another one, or type.',viewer_stopped:'Stopped. Your text is kept.',hidden:'Stopped because you left the page. Your text is kept.',dismissed:'Press Speak again and allow it, or type.',stopped:'Stopped. Your text is kept.',time_limit:'Stopped after an hour. Press Speak to go on.',rate_limited:'Claude is busy listening somewhere else. Try again shortly, or type.',upstream_error:'The microphone or the speech service failed. Try again, or type.'})
 const off=x=>{$('mic').disabled=$('lang').disabled=x};off(true);try{dictation=await claude.use('dictation')}catch{}
 if(!dictation)return tell('Speaking works here only in Chrome, Edge or the Claude desktop app. Type instead.')
 off(false);tell('');dictation.onPartial(e=>{if(talk&&!talk.ended){talk.now=e.text;talk.tell()}});dictation.onFinal(e=>{if(talk&&!talk.ended){talk.now='';talk.done.push(e.text);talk.tell()}});dictation.onState(e=>{if(e.state==='idle'&&talk)talk.end(e.reason)})})
