// Only in the single HTML file (build.py): everything stays in this browser. Nano runs in a worker (engine.js), recordings, captions and marks are in IndexedDB.
// It answers what page.html asks a server for, as linux/cloud.js does on claude.ai.
const un=async t=>new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(t),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
let db=null
const idb=()=>db??=new Promise((ok,no)=>{const q=indexedDB.open('nano-checker',1);q.onupgradeneeded=()=>{for(const s of ['recs','files','results','checks','model'])q.result.createObjectStore(s)};q.onsuccess=()=>ok(q.result);q.onerror=()=>no(Error('This browser does not let the page keep anything ('+q.error?.message+'). Open it in Chrome or Edge, not in a private window.'))})
const full=e=>Error(e?.name==='QuotaExceededError'?'There is not enough room on the disk for this browser.':'It could not be saved ('+(e?.message||e)+').')
const tx=async(stores,mode,f)=>{const t=(await idb()).transaction(stores,mode);const r=f(...[].concat(stores).map(s=>t.objectStore(s)));return new Promise((ok,no)=>{t.oncomplete=()=>ok(r?.result);t.onabort=t.onerror=()=>no(full(t.error))})}
const read=(s,k)=>tx(s,'readonly',o=>o.get(k)),write=(s,k,v)=>tx(s,'readwrite',o=>o.put(v,k)),everything=s=>tx(s,'readonly',o=>o.getAll())
const stamp=()=>{const d=new Date;return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,19).replace('T',' ')}
const short=c=>c?{marks:c.marks.length,right:c.right,listened:c.listened}:null
const ownRec=r=>({...r,source:'own',own:true,holdout:false})

async function CLOUD(path,o){const u=new URL(path,'http://x'),i=u.searchParams.get('id')
 if(u.pathname==='/list'){const [r,c]=await Promise.all([everything('recs'),everything('checks')]),by=new Map(c.filter(c=>!c.older).map(c=>[c.id,c]));setTimeout(begin);return{recordings:r.map(r=>({...ownRec(r),check:short(by.get(r.id))})),surahs:SURAHS}}
 if(u.pathname==='/open'){const [result,check]=await Promise.all([read('results',i),read('checks',i)]);return{result:result||null,check:check||null}}
 if(u.pathname==='/check'){const b=JSON.parse(o.body),r=await read('results',i),title=recs.find(r=>r.id===i)?.title;return tx('checks','readwrite',s=>{const q=s.get(i),out={};q.onsuccess=()=>{const old=q.result;if((old?.rev||0)!==b.rev){out.old=true;return}
   const now=stamp();s.put({id:i,title,rev:b.rev+1,started:old?old.started:now,saved:now,right:b.right,listened:b.listened,marks:b.marks,judged:old?old.judged:r},i)};return{result:out}}).then(x=>{if(x.old){const e=Error('This recording was changed in another window. Reload this page to go on.');e.status=409;throw e}return{rev:b.rev+1}})}
 if(u.pathname==='/renew'){await tx('checks','readwrite',s=>{const q=s.get(i);q.onsuccess=()=>{if(q.result)s.put({...q.result,older:true},i+'~'+Date.now());s.delete(i)}});return{}}
 throw Error('unknown '+u.pathname)}

// ---- sound and picture
let soundReady=Promise.resolve(),blobUrl=''
function sound(r,still){const a=$('a');a.removeAttribute('src');a.load();a.hidden=true;soundReady=read('files',r.id).then(f=>{if(!still())throw Object.assign(Error(),{name:'AbortError'});if(!f)throw Error()
  if(blobUrl)URL.revokeObjectURL(blobUrl);a.src=blobUrl=URL.createObjectURL(f);a.onloadedmetadata=()=>{a.hidden=!a.videoWidth};setSpeed(speed)});soundReady.catch(e=>{if(e.name!=='AbortError'&&still())warnAudio()})}

// ---- what is worth a listen, from Nano's own output (the same marks as linux/run.py)
const FOLD={'ٱ':'ا','أ':'ا','إ':'ا','آ':'ا','ى':'ي','ؤ':'و','ئ':'ي','ة':'ه','ء':''},bare=s=>[...s].filter(c=>/\p{Lo}/u.test(c)).map(c=>FOLD[c]??c).join('').replaceAll('ا','')||'ا'
function same(a,b){let n=0;const go=(a0,a1,b0,b1)=>{let bi=a0,bj=b0,bk=0,L={};for(let i=a0;i<a1;i++){const N={};for(let j=b0;j<b1;j++)if(a[i]===b[j]){const k=N[j]=(L[j-1]||0)+1;if(k>bk){bi=i-k+1;bj=j-k+1;bk=k}}L=N}if(bk){n+=bk;go(a0,bi,b0,bj);go(bi+bk,a1,bj+bk,b1)}};go(0,a.length,0,b.length);return a.length+b.length?2*n/(a.length+b.length):1}
const near=(a,b)=>same(bare(a),bare(b))
function judge(r){const nano=r.nanoWords,ws=r.words,used=new Set
 for(const w of ws){const why=[],by=nano.map((_,k)=>k).filter(k=>nano[k].start<w.end+.25&&nano[k].end>w.start-.25)
  if(by.length){let best=by[0],s=-1;for(const k of by){const x=near(w.text,nano[k].w);if(x>s){s=x;best=k}}if(s>=.5)used.add(best);if(Math.max(s,near(w.text,by.map(k=>nano[k].w).join('')))<.6)why.push('heard:'+nano[best].w)}else why.push('silent')
  if(w.estimated)why.push('guessed');if(w.end-w.start<.12)why.push('short');if(w.madds.some(m=>m.golden>=4&&m.harakat<m.golden*.3||m.harakat>Math.max(8,m.golden*2)))why.push('stretch');if(why.length)w.why=why}
 r.left=nano.filter((n,k)=>!used.has(k)&&!ws.some(w=>w.start<n.end-.05&&w.end>n.start+.05));const f={};for(const w of ws)if(w.ayah>0)(f[w.surah]??=[]).push(w.ayah);r.found=Object.entries(f).map(([s,a])=>({surah:+s,from:Math.min(...a),to:Math.max(...a)}));r.agrees=null
 const bad=ws.filter(w=>w.why).length+r.left.length;r.look=bad;r.doubt=ws.length?+(bad/(ws.length+r.left.length)).toFixed(3):1}

// ---- Nano
let worker=null,job=null,busyNow=false,rest=0,model=null
const NEED={'encoder.onnx':ENCODER_BYTES,'decoder.onnx':DECODER_BYTES}
async function wave(f){const c=new OfflineAudioContext(1,1,16000),buf=await f.arrayBuffer();let b,shift=0;try{b=await c.decodeAudioData(buf.slice(0))}catch{const r=(()=>{try{return mp4ToAdts(buf)}catch{return null}})();if(!r)throw Error('There is no sound in this file, or this browser cannot read it.');b=await c.decodeAudioData(r.adts.buffer).catch(()=>{throw Error('This browser cannot read the sound of this file.')});shift=r.shift}
 const n=b.length,k=Math.round(shift*16000);let out=new Float32Array(n);for(let c=0;c<b.numberOfChannels;c++){const x=b.getChannelData(c);for(let i=0;i<n;i++)out[i]+=x[i]/b.numberOfChannels}
 if(k>0)out=out.slice(k);else if(k<0){const p=new Float32Array(n-k);p.set(out,-k);out=p}if(out.length<1600)throw Error('There is no sound in this file.');return out}
const MEMORY='There was not enough free memory. Close other programs and tabs, then press Try again.'
function stopNano(){clearTimeout(rest);worker?.terminate();worker=null}
async function startNano(){if(worker)return;const parts={};for(const s of document.querySelectorAll('[data-part]'))parts[s.dataset.part]=await un(s.textContent);const code=await un($('worker').textContent)
 const w=worker=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));try{await new Promise((ok,no)=>{w.onmessage=e=>e.data.ready?ok():e.data.broken?no(Error(e.data.broken)):job&&(job.part=e.data.loading||0);w.onerror=e=>no(Error(e.message||'memory'));w.postMessage({init:{parts,encoder:model['encoder.onnx'],decoder:model['decoder.onnx']}})})}catch(e){stopNano();throw Error(/memory|alloc|bad_alloc|array buffer/i.test(e.message)?MEMORY:'Nano could not start: '+e.message)}}
async function hear(r){job={id:r.id,stage:'Reading the sound',part:0};const f=await read('files',r.id);if(!f)throw Error('The file is gone.');const pcm=await wave(f),seconds=pcm.length/16000;job.stage='Starting Nano';await startNano()
 return new Promise((ok,no)=>{job.stop=()=>{stopNano();ok(null)};worker.onerror=e=>{stopNano();no(Error(MEMORY))};worker.onmessage=async e=>{const d=e.data;if(d.stage)Object.assign(job,{stage:d.stage,part:d.part});if(d.error){stopNano();no(Error(/memory|alloc/i.test(d.error)?MEMORY:'Nano stopped: '+d.error))}
   if(d.json){const x=JSON.parse(d.json);judge(x);x.version=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(d.json)))].slice(0,6).map(b=>b.toString(16).padStart(2,'0')).join('');x.seconds=seconds;ok(x)}};worker.postMessage({id:r.id,pcm},[pcm.buffer])})}
async function run(){if(busyNow||!model)return;busyNow=true;clearTimeout(rest);let r
 while(r=recs.filter(r=>r.state==='waiting').sort((a,b)=>a.added<b.added?-1:1)[0]){let x;try{x=await hear(r)}catch(e){x={failed:e.message,version:'f'+Date.now().toString(36)}}
  job=null;if(!x||!recs.includes(r))continue
  Object.assign(r,{chain:CHAIN,state:x.failed?'failed':x.words.length?'ok':'empty',version:x.version,words:x.words?.length,doubt:x.doubt,look:x.look},x.seconds?{seconds:+x.seconds.toFixed(1)}:{})
  try{await tx(['recs','results'],'readwrite',(a,b)=>{a.put(line(r),r.id);b.put(x,r.id)})}catch(e){addMsg(e.message,true)}
  againButton();list();if(r===rec&&!dirty&&!mic){view=noCaps(r)?'empty':'todo';open(r)}}
 busyNow=false;rest=setTimeout(stopNano,180000)}  // three quiet minutes: gives its memory back
const line=({id,title,seconds,added,state,version,words,doubt,look,chain})=>({id,title,seconds,added,state,version,words,doubt,look,chain})
// recordings captioned by an older Nano: heard again only when the user wants it; the marks stay with the captions they were made on
function againButton(){const old=recs.filter(r=>r.state!=='waiting'&&r.chain!==CHAIN),b=$('hearagain');b.hidden=!old.length||!model;b.textContent=`Caption my ${old.length} older recording${old.length>1?'s':''} again with the improved Nano`;b.onclick=async()=>{b.hidden=true;for(const r of old){r.state='waiting';await write('recs',r.id,line(r))}list();run()}}

// ---- choosing the model, adding files
const addMsg=(t,bad)=>{const m=$('addmsg');m.hidden=!t;m.textContent=t;m.className=bad?'err':'dim'}
const stageText=r=>!model?'First choose the Nano model on this page.':job?.id===r.id?`${job.stage}…${job.part>0?' '+Math.round(job.part*100)+'%':''}`:job?'Waiting for its turn.':'Starting…'
function askButton(r){const w=$('warn');w.hidden=false
 if(r.state==='failed'){const b=el('button','main','Try again');b.style.marginInlineStart='10px';b.onclick=async()=>{b.disabled=true;r.state='waiting';r.version=undefined;await tx(['recs','results'],'readwrite',(a,c)=>{a.put(line(r),r.id);c.delete(r.id)});open(r);run()};w.append(b);return}
 const p=el('div','dim',stageText(r));p.id='stage';w.append(p)}
function ownInfo(i,r){const b=el('button','','Delete this recording');b.style.cssText='min-height:34px;font-size:13px;margin-inline-start:10px';i.append(` ${clock(r.seconds)} · Only in this browser`,b)
 b.onclick=async()=>{if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Delete it and your marks for good?';b.style.background='var(--red)';b.style.color='#0D0D0F';return}
  b.disabled=true;stopMic(true);clearTimeout(timer);if(busy)await busy;dirty=false;a.pause();a.hidden=true;const k=recs.indexOf(r);try{await tx(['recs','files','results','checks'],'readwrite',(...s)=>{for(const x of s)x.delete(r.id)})}catch(e){b.disabled=false;warn(e.message);return}
  if(k>=0)recs.splice(k,1);if(job?.id===r.id)job.stop?.();rec=null;if(!shown().length)view='todo';list();const n=shown()[0]||recs[0];if(n)open(n);else begin()}}
async function takeModel(files){const got={};for(const f of files)if(NEED[f.name]===f.size)got[f.name]=f;const miss=Object.keys(NEED).filter(n=>!got[n]&&!model?.[n]);const m=$('modelmsg');m.className='err'
 if(miss.length){m.textContent=`Not found: ${miss.join(' and ')}. Choose both files together.`;return}
 m.className='dim';m.textContent='Keeping the model in this browser, only this once…';model={...model,...got};try{for(const n in got)await write('model',n,got[n]);model=Object.fromEntries(await Promise.all(Object.keys(NEED).map(async n=>[n,await read('model',n)])));m.textContent=''}catch(e){addMsg('The model works now, but could not be kept: choose it again next time. '+e.message,true)}
 begin();run()}
async function addFiles(files){const bad=[];let last=null,n=0;$('add').disabled=true
 for(const f of files){n++;if(NEED[f.name]){continue}addMsg(`Adding ${files.length>1?n+' of '+files.length+': ':''}${f.name}…`)
  if(!/^(video|audio)\//.test(f.type)&&!/\.(mkv|opus|m4a|mov|mp4|webm|mp3|wav|ogg|flac|aac)$/i.test(f.name)){bad.push(`${f.name}: this is not a video or a sound.`);continue}
  const r={id:'own-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),title:f.name.replace(/\.[^.]+$/,'').slice(0,200)||'Recording',seconds:await lengthOf(f),added:stamp()+'.'+String(n).padStart(4,'0'),state:'waiting'}
  try{await tx(['recs','files'],'readwrite',(a,b)=>{a.put(line(r),r.id);b.put(f,r.id)});last=ownRec(r);recs.push(last)}catch(e){bad.push(f.name+': '+e.message)}}
 $('add').disabled=false;addMsg(bad.join(' '),true);if(last){view='waiting';$('find').value='';sort();for(const r of recs)r.hay??=r.title.toLowerCase();list();document.body.classList.remove('list');begin();open(last);run()}}
const lengthOf=f=>new Promise(r=>{const v=document.createElement('video'),u=URL.createObjectURL(f),end=x=>{clearTimeout(t);URL.revokeObjectURL(u);r(isFinite(x)?+x.toFixed(1):0)},t=setTimeout(()=>end(0),5000);v.preload='metadata';v.onloadedmetadata=()=>end(v.duration);v.onerror=()=>end(0);v.src=u})
async function begin(){if(!model){const g=await Promise.all(Object.keys(NEED).map(n=>read('model',n).catch(()=>null)));if(g.every(Boolean))model=Object.fromEntries(Object.keys(NEED).map((n,k)=>[n,g[k]]))}
 againButton();$('setup').hidden=!!model;$('start').hidden=!model||recs.length>0;if(!recs.length){$('ttl').textContent='Nano checker';$('info').textContent='';warn('');$('work').hidden=true}if(model)run()}
async function saveChecks(){const c=await everything('checks');if(!c.length)return addMsg('You have not marked anything yet.');const u=URL.createObjectURL(new Blob([JSON.stringify(c,null,1)],{type:'application/json'})),l=el('a');l.href=u;l.download='nano-checks-'+stamp().slice(0,10)+'.json';l.click();setTimeout(()=>URL.revokeObjectURL(u),5000)}
addEventListener('DOMContentLoaded',()=>{setInterval(()=>{const p=$('stage');if(p&&rec)p.textContent=stageText(rec)},300);$('add').hidden=$('addhint').hidden=$('savechecks').hidden=false;$('src').hidden=true;const pick=(i,f)=>{$(i).onchange=()=>{const x=[...$(i).files];$(i).value='';if(x.length)f(x)}};$('add').onclick=$('add2').onclick=()=>$('file').click();$('pickmodel').onclick=()=>$('modelfile').click();$('savechecks').onclick=saveChecks;pick('file',addFiles);pick('modelfile',takeModel)
 addEventListener('dragover',e=>e.preventDefault());addEventListener('drop',e=>{e.preventDefault();const f=[...e.dataTransfer.files];if(f.some(f=>NEED[f.name]))takeModel(f);if(f.some(f=>!NEED[f.name]))addFiles(f)})})
addEventListener('beforeunload',e=>{if(job)e.preventDefault()})
