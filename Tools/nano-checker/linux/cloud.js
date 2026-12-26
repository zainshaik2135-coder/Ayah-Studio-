// Only in the claude.ai copy (cloud.py): the page's own files + database instead of serve.py, Claude's dictation instead of the browser's.
const jsonFile=async n=>{const r=await fetch(n);if(!r.ok)throw Error('A part of this page could not be loaded ('+r.status+'). Reload the page.');return r.json()}
const keep=(m,k,f)=>{if(!m.has(k)){const p=f();m.set(k,p);p.catch(()=>m.delete(k))}return m.get(k)}
const shards=new Map,packs=new Map,num=n=>String(n).padStart(3,'0')
let all=new Map,db=null
const limit=(p,s,t)=>Promise.race([p,new Promise((_,f)=>setTimeout(()=>f(Error(t)),s*1000))])
const asError=e=>e instanceof Error?e:Error(e?.code==='quota_exceeded'?'The storage is full. Tell Claude.':'Your checks cannot be reached right now'+(e?.code?' ('+e.code+')':'')+'.')
const partOf=async(r,v,n)=>{const s=await limit(db.doc(`videoresults/${r.id}-${v}-${n}`).get(),20,'The captions cannot be reached right now.');if(!s.exists)throw Error('The captions of this video are not complete. Tell Claude.');return s.data()}
const ownResult=async(r,v)=>{if(!v)return null;const p=await partOf(r,v,0),rest=await Promise.all(Array.from({length:p.parts-1},(_,k)=>partOf(r,v,k+1)));return{...JSON.parse([p,...rest].map(x=>x.json).join('')),version:v}}
const resultOf=async(r,v)=>{if(r.own)return ownResult(r,v||r.version);const p=r.results?.[v||r.version];return p?(await keep(shards,p[0],()=>jsonFile(`results-${num(p[0])}.json`)))[p[1]]:null}
const docOf=async i=>{const s=await limit(db.doc('checks/'+i).get(),20,'Your checks cannot be reached right now.');return s.exists?s.data():null}
const short=c=>({marks:c.marks.length,right:c.right,listened:c.listened})
const stamp=()=>{const d=new Date;return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,19).replace('T',' ')}
async function CLOUD(u,o){try{return await answer(new URL(u,'http://x'),o)}catch(e){throw asError(e)}}
async function answer(u,o){const i=u.searchParams.get('id'),r=all.get(i)
 if(u.pathname==='/list'){const [list,surahs,d]=await Promise.all([jsonFile('list.json'),jsonFile('surahs.json'),limit(claude.use('db'),75,'Your checks cannot be reached. Open this page while signed in to Claude, then reload it.')])
  if(!d)throw Error('Your checks cannot be reached. Open this page while signed in to Claude, then reload it.');db=d;list.push(...(await limit(db.collection('videos').limit(1000).get(),30,'Your videos could not be read. Reload the page.')).docs.map(ownRec));all=new Map(list.map(r=>[r.id,r]))
  // two queries: one answers with 1,000 at most
  for(const h of [true,false]){const q=await limit(db.collection('checks').where('holdout','==',h).limit(1000).get(),30,'Your saved checks could not be read. Reload the page.');for(const s of q.docs){const x=all.get(s.id);if(x)x.check=short(s.data())}}
  watchVideos();  return{recordings:list,surahs}}
 if(!r)throw Error('This recording is not known.')
 if(u.pathname==='/open'){const [c,result]=await Promise.all([docOf(i),resultOf(r)]);return{result,check:c&&{...structuredClone(c),judged:await resultOf(r,c.version)}}}
 if(u.pathname==='/check'){const b=JSON.parse(o.body),old=await docOf(i)
  if(old&&old.rev>b.rev){const e=Error('This recording was changed in another window. Reload this page to go on.');e.status=409;throw e}
  const now=stamp();await limit(db.doc('checks/'+i).set({title:r.title,holdout:r.holdout,rev:b.rev+1,started:old?old.started:now,saved:now,version:b.version,right:b.right,listened:b.listened,marks:b.marks}),20,'Your checks cannot be reached right now.');return{rev:b.rev+1}}
 if(u.pathname==='/renew'){const c=await docOf(i);if(c){await db.doc(`older/${i}-${Date.now()}`).set(structuredClone(c));await db.doc('checks/'+i).delete()}return{}}
 throw Error('unknown '+u.pathname)}

// ---- sound: many recordings in one file, cut out here
let soundReady=Promise.resolve(),blobUrl=''
function sound(r,still){const a=document.getElementById('a');a.removeAttribute('src');a.load();a.hidden=!r.asset;if(r.asset){a.src='/_blob/'+r.asset;soundReady=Promise.resolve();return}if(!r.sound&&!r.ogg)return
 const [n,at,len]=r.sound||[r.ogg,0];soundReady=keep(packs,n,async()=>{const x=await fetch(r.ogg||`sound-${num(n)}.ogg`);if(!x.ok)throw Error('sound '+x.status);return x.arrayBuffer()}).then(b=>{if(!still())throw Object.assign(Error(),{name:'AbortError'})
  if(blobUrl)URL.revokeObjectURL(blobUrl);a.src=blobUrl=URL.createObjectURL(new Blob([b.slice(at,len?at+len:undefined)],{type:'audio/ogg; codecs=opus'}));setSpeed(speed)
  for(const k of packs.keys())if(packs.size>6&&k!==n)packs.delete(k)});soundReady.catch(e=>{if(e.name!=='AbortError'&&still())warnAudio()})}

// ---- the user's own videos: kept with this page (assets), one line each in videos/<id>; Claude hears them and writes videoresults/<id>-<version>-<part>
let assets=null
const ownRec=s=>({...s.data(),id:s.id,source:'own',own:true,holdout:false})
function watchVideos(){db.collection('videos').onSnapshot(q=>{const now=new Map(q.docs.map(s=>[s.id,ownRec(s)]));let again=null,news=false
  for(const [i,n] of now){const o=all.get(i);if(!o){all.set(i,n);recs.push(n);news=true}else if(o.version!==n.version||o.state!==n.state){Object.assign(o,n);news=true;if(o===rec&&!res)again=o}}
  if(!q.metadata?.fromCache)for(const r of recs.filter(r=>r.own&&!now.has(r.id))){all.delete(r.id);recs.splice(recs.indexOf(r),1);news=true}
  if(news){sources($('src').value);if(again){view=noCaps(again)?'empty':'todo';open(again)}else list()}},()=>{})}
const addMsg=(t,bad)=>{const m=$('addmsg');m.hidden=!t;m.textContent=t;m.className=bad?'err':'dim'}
const lengthOf=f=>new Promise(r=>{const v=document.createElement('video'),u=URL.createObjectURL(f),end=x=>{clearTimeout(t);URL.revokeObjectURL(u);r(isFinite(x)?+x.toFixed(1):0)},t=setTimeout(()=>end(0),8000);v.preload='metadata';v.onloadedmetadata=()=>end(v.duration);v.onerror=()=>end(0);v.src=u})
const MB=1048576,why=e=>e?.code==='quota_or_state'?'There is no room left for videos. Delete some you no longer need.':e?.code==='unsupported_type'?e.message:e?.code==='rate_limited'?'Too many at once. Try again in a minute.':'It could not be saved'+(e?.code?' ('+e.code+')':'')+'. Try again.'
async function addVideos(files){const bad=[];let last=null,n=0;$('add').disabled=true
 for(const f of files){n++
  if(!['video/mp4','video/webm'].includes(f.type)){bad.push(`${f.name}: only MP4 and WebM videos can be added here. Attach it to Claude in the chat instead.`);continue}
  if(f.size>32*MB){bad.push(`${f.name}: it has ${Math.ceil(f.size/MB)} MB, the most is 32 MB. Cut it shorter, or attach it to Claude in the chat.`);continue}
  addMsg(`Uploading ${files.length>1?n+' of '+files.length+': ':''}${f.name}… Keep this page open.`);let up=null
  try{const seconds=await lengthOf(f);up=await assets.upload(f);const i='own-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),d={title:f.name.replace(/\.[^.]+$/,'').slice(0,200)||'Video',asset:up.id,bytes:f.size,seconds,added:stamp(),state:'waiting'}
   await limit(db.doc('videos/'+i).set(d),20,'');last=all.get(i);if(!last){last={...d,id:i,source:'own',own:true,holdout:false};all.set(i,last);recs.push(last)}}
  catch(e){if(up)assets.delete(up.id).catch(()=>{});bad.push(`${f.name}: ${why(e)}`)}}
 $('add').disabled=false;addMsg(bad.join(' '),true);if(last){view='waiting';$('find').value='';sources('');list();document.body.classList.remove('list');open(last)}}
function ownInfo(i,r){const b=document.createElement('button');b.textContent='Delete this recording';b.style.cssText='min-height:34px;font-size:13px;margin-inline-start:10px';i.append(` ${clock(r.seconds)} · Private`,...(assets?[b]:[]));b.onclick=()=>{if(b.dataset.sure)return drop(r,b);b.dataset.sure=1;b.textContent='Delete it and your marks for good?';b.style.background='var(--red)';b.style.color='#0D0D0F'}}
async function drop(r,b){b.disabled=true;b.textContent='Deleting…';stopMic(true);clearTimeout(timer);if(busy)await busy;dirty=false
 try{if(r.asset)await assets.delete(r.asset);if(r.version){const p=await db.doc(`videoresults/${r.id}-${r.version}-0`).get();for(let k=p.exists?p.data().parts-1:-1;k>=0;k--)await db.doc(`videoresults/${r.id}-${r.version}-${k}`).delete()}
  await db.doc('checks/'+r.id).delete();await db.doc('videos/'+r.id).delete()}catch(e){b.disabled=false;b.textContent='Try to delete again';warn('The recording could not be deleted completely'+(e?.code?' ('+e.code+')':'')+'.');return}
 all.delete(r.id);const k=recs.indexOf(r);if(k>=0)recs.splice(k,1);sources($('src').value);if(!shown().length)view='todo';list();const n=shown()[0]||recs[0];if(n)open(n)}
addEventListener('DOMContentLoaded',async()=>{try{assets=await claude.use('assets')}catch{}if(!assets)return;$('add').hidden=$('addhint').hidden=false;$('add').onclick=()=>$('file').click();$('file').onchange=()=>{const f=[...$('file').files];$('file').value='';if(f.length&&db)addVideos(f)}})

// ---- "Caption it": asks Claude from here, who runs Nano (it is too big for this page) and writes the captions back
let comments=null,thread='',asking=false
const CHAT='Write “hear my videos” to Claude in the chat instead.'
const ASKERR={consent_required:'Allow this page to write to Claude, then press the button again.',rate_limited:'Too many at once. Try again in a minute.'}
function askButton(r){const w=$('warn'),b=document.createElement('button'),t=document.createElement('span');b.id='caption';b.className='main';b.style.marginInlineStart='10px';w.append(b,' ',t)
 const paint=()=>{const at=r.asked;b.textContent=at?'Ask again':'Caption it';b.className=at?'':'main';t.textContent=at?`Claude was asked at ${at.slice(11,16)}. The captions appear here by themselves, usually after a few minutes.`:''}
 paint();if(!comments)t.textContent=(b.hidden=true)&&CHAT
 b.onclick=async()=>{if(asking)return;asking=b.disabled=true;t.textContent='Asking Claude…';let m=''
  try{const s=await comments.canSendToClaude();if(s!=='available')throw{code:s}
   const text='Caption my recordings on this page that wait for captions (hear my videos).',x=await comments.sendToClaude(thread?{threadId:thread,text}:{anchor:await comments.anchorFor($('ttl')),text});thread=x.threadId;const asked=stamp()
   for(const o of recs.filter(o=>o.own&&o.state==='waiting')){o.asked=asked;db.doc('videos/'+o.id).update({asked}).catch(()=>{})}}
  catch(e){if(e?.code==='reply_limit'||e?.code==='not_found')thread='';m=ASKERR[e?.code]||'Claude cannot be reached from here right now'+(e?.code?' ('+e.code+')':'')+'. '+CHAT}
  asking=b.disabled=false;paint();if(m)t.textContent=m}}
addEventListener('DOMContentLoaded',async()=>{try{comments=await claude.use('comments')}catch{}if(comments&&rec?.own&&!res&&!asking&&$('caption')){$('caption').remove();$('warn').lastChild?.remove();askButton(rec)}})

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
