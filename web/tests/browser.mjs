// The website in a real Chrome (headless), driven over its debugging port.  node tests/browser.mjs <effects|editor|export|export_old_safari|gestures|capture>
// Each part has its own server, browser profile and port, so parts can run at the same time. Needs ffmpeg and Chrome.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const part = process.argv[2] ?? 'editor', n = ['effects', 'editor', 'export', 'capture', 'gestures', 'export_old_safari', 'start', 'finder', 'together', 'ai', 'mask', 'drop', 'water', 'scroll', 'sharp', 'template', 'pace', 'same', 'parts', 'layers', 'movable', 'unreached', 'movable_finger', 'compact', 'compact_pc', 'clear', 'film', 'fades', 'fades_pc', 'fades_export', 'fades_file', 'light', 'copies', 'copies_export', 'steady', 'monkey', 'trimmed'].indexOf(part), web = fileURLToPath(new URL('..', import.meta.url));
const seed = Number(process.env.SEED ?? 0); // monkey: another run of it, also beside the first
const temp = mkdtempSync(join(tmpdir(), 'ayah-web-')), out = process.env.AYAH_TEST_OUT ?? join(tmpdir(), 'ayah-web-shots'), port = 8800 + n + seed, debug = 9330 + n + seed;
mkdirSync(out, { recursive: true });
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
// a.mp4: a bar that moves with time and a 440 Hz tone; b.mp4: another shape, 880 Hz; c.mp3: 5 s of bursts with silences
ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=6', '-f', 'lavfi', '-i', 'sine=440:d=6', '-vf', 'hue=s=0', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', join(temp, 'a.mp4'));
ff('-f', 'lavfi', '-i', 'color=c=0x2040c0:s=360x640:r=30:d=3', '-f', 'lavfi', '-i', 'sine=880:d=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', join(temp, 'b.mp4'));
ff('-f', 'lavfi', '-i', "aevalsrc='0.5*sin(2*PI*300*t)*lt(mod(t,1.5),1)':d=5:s=44100", join(temp, 'c.mp3'));

const server = spawn(process.execPath, [join(web, process.env.AYAH_BUILT ? 'tools/preview.mjs' : 'tools/dev.mjs'), String(port)], { env: { ...process.env, AYAH_TEST_MEDIA: temp, AYAH_DIST: join(temp, 'site') }, stdio: ['ignore', 'pipe', 'inherit'] });
const chromePath = process.env.CHROME ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const chrome = spawn(chromePath, ['--headless=new', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--remote-debugging-port=${debug}`, `--user-data-dir=${join(temp, 'profile')}`, '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--mute-audio', 'about:blank'], { stdio: 'ignore' });

const PARTS = {
  // How far each section has to be scrolled, on a phone and on a computer; nothing may stand out at the side or be cut off.
  async compact({ js, begin, add, caption, until, click, wait, size, shot }) {
    const out = {}, wide = [], small = [];
    const see = async (at, name) => {
      await wait(250); await shot(`compact-${at}-${name}`.replace(/ /g, '-'));
      const r = await js(`const b=[...document.querySelectorAll('.panel-body,.tap-setup,.home')].find(e=>e.offsetParent&&e.clientHeight), over=[], tiny=[]; for(const e of document.querySelectorAll('button,.row,.group,.segments,.pills')) { if(!e.offsetParent) continue; const r=e.getBoundingClientRect(); if(!r.width) continue; if(!e.closest('.chips,.tools')&&(r.right>innerWidth+1||r.left<-1)) over.push(e.className+' '+e.textContent.slice(0,20)); if(e.tagName==='BUTTON'&&!e.closest('.word')&&Math.min(r.width,r.height)<26) tiny.push(e.className+' '+(e.title||e.textContent).slice(0,20)+' '+Math.round(r.height)); } return {all:b?.scrollHeight??0,view:b?.clientHeight??0,over,tiny}`);
      (out[name] ??= {})[at] = r.view ? `${r.all}/${r.view} = ${(r.all / r.view).toFixed(1)}` : '-'; wide.push(...r.over.map(x => at + ' ' + name + ': ' + x)); small.push(...r.tiny.map(x => at + ' ' + name + ': ' + x));
    };
    await size(390, 844, true); await begin(); await add(['a.mp4', 'c.mp3']); await js(caption);
    for (const [at, w, h] of [part === 'compact' ? ['phone', 390, 844] : ['pc', 1366, 768]]) {
      await size(w, h, at === 'phone'); await wait(400); await see(at, 'main');
      await click('Others'); await see(at, 'text empty'); await js(`[...document.querySelectorAll('.adds button')].find(b=>b.textContent==='Text').click()`); await see(at, 'text one'); await js(`ayah.doc.elements=[]; ayah.pickThing(null); ayah.touched(); ayah.section('main')`); await wait(200);
      await js(`ayah.pickClip(ayah.doc.videoClips[0])`); await until('ayah.captions', 'captions screen'); await wait(300);
      await click('Captions'); await js(`ayah.captions.showWords(false)`); await see(at, 'list'); await js(`ayah.captions.showWords(true)`); await see(at, 'tap'); await js(`ayah.captions.tap.showSetup(true)`); await see(at, 'tap setup'); await js(`ayah.captions.showWords(false)`);
      await click('Text'); await see(at, 'style arabic'); await js(`document.querySelectorAll('.panel-body').forEach(e=>e.scrollTop=9999)`); await see(at, 'style arabic end');
      await click('Effects'); await until(`[...document.querySelectorAll('.tile')].filter(b=>/text/i.test(b.textContent)&&b.offsetParent).slice(0,3).every(b=>{const c=b.querySelector('canvas'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<p.length;i+=4)if(p[i]>90)return true})`, 'boxes of the text effects drawn', 8000); await see(at, 'effects none'); await js(`document.querySelectorAll('.tile')[1].click()`); await see(at, 'effects one'); await js(`document.querySelectorAll('.panel-body').forEach(e=>e.scrollTop=9999)`); await see(at, 'effects one end'); await js(`document.querySelectorAll('.tile')[1].click()`);
      await click('Transition'); await see(at, 'transition'); await click('Word by word'); await see(at, 'words'); await click('Templates and presets'); await see(at, 'templates'); await click('Captions'); await wait(200);
      await js(`ayah.closeCaptions()`); await wait(300);
      if (await js('return !!ayah.captions')) throw new Error('still in the captions screen');
    }
    console.table(out); console.log('smaller than 26 px:\n' + ([...new Set(small)].join('\n') || 'none'));
    assert.deepEqual([...new Set(wide)], [], 'stands out at the side');
  },
  // Every effect draws, changes the picture, and gives the same picture for the same time.
  async effects({ js, begin, add, caption, until, shot }) {
    await begin(); await add(['a.mp4']); await js(caption);
    await js(`ayah.player.seekTo(1.2)`);
    await until(`ayah.player.picture()&&!ayah.player.lanes.values().next().value.el.seeking`, 'first frame');
    const r = await js(`
      const M=ayah, defs=M.testEffects(), g=M.gpu.gl, w=M.canvas.width, h=M.canvas.height, out=[], c=M.doc.manualCaptions[0];
      cancelAnimationFrame(M.raf);
      await new Promise(r=>setTimeout(r,1500));
      const pic=M.rawPicture(), read=()=>{M.gpu.render({doc:M.doc,time:1.2,...pic,caption:c,local:null});const p=new Uint8Array(w*h*4);g.bindFramebuffer(g.FRAMEBUFFER,null);g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p);return p};
      const diff=(a,b)=>{let n=0;for(let i=0;i<a.length;i+=16)if(Math.abs(a[i]-b[i])>2||Math.abs(a[i+1]-b[i+1])>2||Math.abs(a[i+2]-b[i+2])>2)n++;return n/(a.length/16)};
      M.doc.overlays=[]; const plain=read();
      for(const d of defs){ M.doc.overlays=[{type:d.type,enabled:true,values:{values:Object.entries(d.sample).map(([key,value])=>({key,value}))}}]; M.touchLook();
        try{ const a=read(), b=read(), e=g.getError(); out.push([d.type,+diff(plain,a).toFixed(3),diff(a,b),e]); }catch(x){ out.push([d.type,'ERROR '+x.message]); } }
      return {out,w,h};`);
    console.log(r.w + 'x' + r.h, r.out.map(x => x[0] + ':' + x[1]).join(' '));
    assert.ok(r.out.length >= 60);
    assert.deepEqual(r.out.filter(x => typeof x[1] === 'string' || x[3]), [], 'effects that failed');
    assert.deepEqual(r.out.filter(x => x[2] !== 0), [], 'effects that are not the same twice');
    const still = r.out.filter(x => x[1] === 0).map(x => x[0]);
    console.log('no change with their defaults:', still.join(' ') || 'none');
    assert.ok(still.length <= 8);
    await js(`ayah.doc.overlays=[{type:'textGlow',enabled:true,values:{values:[]}},{type:'fxSnow',enabled:true,values:{values:[]}}]; ayah.touchLook(); ayah.tick(performance.now()); ayah.redraw();`);
    await new Promise(r => setTimeout(r, 900));
    await shot('effects-glow-snow');
  },
  async compact_pc(t) { await PARTS.compact(t); },
  // A finger or a wheel anywhere on the settings moves them, always; an effect never makes the preview soft.
  async scroll({ js, begin, add, caption, until, click, cdp, wait, size, shot }) {
    const bad = [], at = () => js(`return [...document.querySelectorAll('.panel-body,.tiles')].filter(e=>e.offsetParent).map(e=>e.scrollTop)`), reset = v => js(`for(const e of document.querySelectorAll('.panel-body,.tiles')) if(e.offsetParent) e.scrollTop=${v}`);
    const touch = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const swipe = async (x, y, dy) => { await touch('touchStart', x, y); for (let i = 1; i <= 8; i++) { await touch('touchMove', x, y + dy * i / 8); await wait(12); } await touch('touchEnd'); await wait(140); };
    await size(390, 844, true); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }); await begin(); await add(['a.mp4']); await js(caption + `ayah.player.seekTo(1); ayah.pickClip(ayah.doc.videoClips[0]);`); await until('ayah.captions', 'captions screen');
    for (const [tab, group] of process.env.TAB ? [[process.env.TAB, '']] : [['Effects', 'All'], ['Effects', 'Glitch'], ['Text', ''], ['Transition', ''], ['Word by word', ''], ['Templates and presets', '']]) {
      await click(tab); await wait(300); if (group) { await click(group); await wait(150); if (!await js(`return !!document.querySelector('.tile.on')`)) await js(`document.querySelectorAll('.tile')[1].click()`); await wait(200); }
      const [x, y, w, h, room] = await js(`const e=document.querySelector('.panel-body'), r=e.getBoundingClientRect(); return [r.x,r.y,r.width,r.height,e.scrollHeight-e.clientHeight]`);
      if (room < 4) { console.log(tab, 'nothing to scroll'); continue; }
      for (const fx of [0.15, 0.6]) for (const fy of [0.3, 0.7]) for (const way of [-1, 1]) for (const edge of [0, 1]) {
        await wait(120); await reset(way < 0 ? 0 : 99999); if (edge) await js(`for(const e of document.querySelectorAll('.tiles')) if(e.offsetParent) e.scrollTop=${way < 0 ? 99999 : 0}`);
        let a = await at(); for (let n = 0; n < 20; n++) { await wait(60); const c = await at(); if (c.join() === a.join()) break; a = c; } /* the last swipe has stopped gliding */ const y0 = y + h * fy; await swipe(x + w * fx, y0, way * Math.min(90, y0 - 4)); const b = await at();
        const on = await js(`return document.elementFromPoint(${x + w * fx},${y0})?.closest('.cp-square,.cp-hue')?.className??''`); if (on) continue; // the colour square is dragged up and down itself
        if (a.join() === b.join()) bad.push(a.join('/') + ' ' + [tab, group, fx, fy, way < 0 ? 'up' : 'down', edge ? 'boxes at their end' : '', await js(`const e=document.elementFromPoint(${x + w * fx},${y0}); return e.tagName+'.'+e.className`)].join(' '));
      }
      const box = await js(`const e=document.querySelector('.tiles'), p=document.querySelector('.panel-body'); if(!e||!e.offsetParent) return null; p.scrollTop=0; const r=e.getBoundingClientRect(), q=p.getBoundingClientRect(), up=e.scrollHeight-e.clientHeight; e.scrollTop=up-30; return up>40?[r.x+r.width/2,Math.min(r.bottom,q.bottom)-12]:null`);
      if (box) { await wait(80); await swipe(box[0], box[1], -Math.min(150, box[1] - 6)); const moved = await js(`return document.querySelector('.panel-body').scrollTop`); if (moved < 40) bad.push(tab + ' ' + group + ': one swipe past the end of the boxes went on ' + moved); }
    }
    await js(`ayah.captions.back?.()`).catch(() => {});
    console.log(bad.length + ' swipes did nothing\n' + bad.join('\n')); await shot('scroll');
    assert.equal(bad.length, 0);
  },
  // The template on every canvas shape, and its picture at the reference video's own size.
  async template({ js, begin, add, caption, until, wait, shot, click }) {
    await begin(); await add(['a.mp4']); await js(caption + `d.manualCaptions=[{...d.manualCaptions[0],surah:3,ayah:185,startWord:0,endWord:3,start:0.2,end:5.8}]; ayah.touchLook(); ayah.player.seekTo(2); ayah.pickClip(d.videoClips[0]);`); await until('ayah.captions', 'captions screen');
    await click('Templates and presets'); await click('Purple flower'); await wait(2500); await shot('template-app'); console.log(await js(`return [!!ayah.lib.still('builtin:flower'), ayah.doc.elements.length, ayah.canvas.width]`));
    await js(`window.done=null; ayah.testExport(720,25).then(async r=>{const v=document.createElement('video'); v.muted=true; v.src=URL.createObjectURL(r.blob); await new Promise((y,n)=>{v.onloadeddata=y;v.onerror=()=>n(new Error('not playable'))}); const at=async t=>{v.currentTime=t; await new Promise(y=>v.onseeked=y); const c=new OffscreenCanvas(320,180).getContext('2d',{willReadFrequently:true}); c.drawImage(v,0,0,320,180); return c.getImageData(0,90,110,90).data}; const a=await at(1), b=await at(5); let lit=0, moved=0; for(let i=0;i<a.length;i+=4){ lit+=a[i+2]>90; moved+=Math.abs(a[i+2]-b[i+2])>40 } window.done={took:r.took,seconds:r.seconds,lit,moved}},e=>{window.done={error:String(e)}})`);
    await until('window.done', 'export', 60000); const ex = await js('return window.done'); console.log(JSON.stringify(ex)); assert.ok(!ex.error, ex.error); assert.ok(ex.lit > 500 && ex.moved > 150, 'the flower is in the file and turns');
    const pics = await js(`const M=ayah,g=M.gpu.gl,out={}; cancelAnimationFrame(M.raf); const pic=M.rawPicture(), was=[M.canvas.width,M.canvas.height];
      const at=async(name,w,h,t)=>{ M.gpu.resize(w,h); const draw=()=>M.gpu.render({doc:M.doc,time:t,...pic,caption:M.doc.manualCaptions[0],local:null}); draw(); await new Promise(r=>setTimeout(r,500)); draw(); const p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); const b=new OffscreenCanvas(w,h),x=b.getContext('2d'),d=x.createImageData(w,h); for(let y=0;y<h;y++)d.data.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4); x.putImageData(d,0,0); const c=document.createElement('canvas'); c.width=w; c.height=h; c.getContext('2d').drawImage(b,0,0); out[name]=c.toDataURL('image/png'); };
      await at('ref',960,720,3); await at('wide',1280,720,3);
      for(const [a,n,w,h] of [[1,'square',720,720],[2,'tall',720,900],[3,'phone',720,1280]]){ M.doc.metadata.aspectRatio=a; const p=M.testTemplate(); await at(n,w,h,3); } M.doc.metadata.aspectRatio=0; M.testTemplate(); return out;`);
    for (const [k, v] of Object.entries(pics)) writeFileSync(join(out, 'template-' + k + '.png'), Buffer.from(v.split(',')[1], 'base64'));
  },
  // Old film: a dark frame, no real black inside it, an edge that shakes, the exported picture = the one in the preview; pictures of every canvas shape.
  async film({ js, begin, add, caption, until, wait, click, shot }) {
    await begin(); await add(['a.mp4', 'b.mp4']); await js(caption + `d.manualCaptions=[{...d.manualCaptions[0],surah:5,ayah:74,startWord:0,endWord:4,start:0.2,end:5.8}]; ayah.touchLook(); ayah.player.seekTo(2); ayah.pickClip(d.videoClips[0]);`); await until('ayah.captions', 'captions screen');
    await click('Templates and presets'); await click('Old film'); await wait(2500); await shot('film-app');
    const r = await js(`const M=ayah, out={}, nums=[], texts=[]; cancelAnimationFrame(M.raf); const pic=M.rawPicture(), G=M.gpu.constructor;
      const read=(x,w,h,t)=>{ x.render({doc:M.doc,time:t,...pic,caption:M.doc.manualCaptions[0],local:null}); const g=x.gl,p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); return p };
      for(const [a,n,w,h] of [[0,'wide',1280,720],[0,'ref',960,720],[1,'square',720,720],[2,'tall',720,900],[3,'phone',720,1280]]){ M.doc.metadata.aspectRatio=a; M.testTemplate(1); const A=new G(new OffscreenCanvas(w,h),M.lib.still), B=new G(new OffscreenCanvas(w,h),M.lib.still); B.fixed=true;
        read(A,w,h,3); await new Promise(r=>setTimeout(r,500)); const p=read(A,w,h,3), q=read(B,w,h,3), later=read(A,w,h,3.2), cut=read(A,w,h,6), [wide,high]=M.doc.overlays.find(o=>o.type==='fxFilmFrame').values.values.reduce((s,v)=>[v.key==='wide'?+v.value:s[0],v.key==='high'?+v.value:s[1]],[98,88]);
        let corner=0, dark=255, far=0, moved=0, cutMax=0; for(let i=0;i<p.length;i++) far=Math.max(far,Math.abs(p[i]-q[i])); const at=(b,x,y)=>b[(y*w+x)*4];
        for(let y=0;y<6;y++) for(let x=0;x<6;x++) corner=Math.max(corner,at(p,x,y)); for(let y=h*.72|0;y<h*.76;y++) for(let x=w*.3|0;x<w*.7;x++){ dark=Math.min(dark,at(p,x,y)); cutMax=Math.max(cutMax,at(cut,x,y)); }
        const edge=Math.round(h*(1-high/100)/2); for(let y=edge-3;y<edge+3;y++) for(let x=w*.3|0;x<w*.7;x++) moved+=Math.abs(at(p,x,y)-at(later,x,y)); nums.push([n,corner,dark,far,moved,cutMax,A.gl.getError()]);
        const b=new OffscreenCanvas(w,h),x=b.getContext('2d'),d=x.createImageData(w,h); for(let y=0;y<h;y++)d.data.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4); x.putImageData(d,0,0); const c=document.createElement('canvas'); c.width=w; c.height=h; c.getContext('2d').drawImage(b,0,0); out[n]=c.toDataURL('image/png'); 
        // Captions with a translation of one line, two lines, and long ones: what is drawn of each text, alone on black, lies in the window and not on the other
        const bare={...M.doc,overlays:[],elements:[]}, tr=M.doc.captionLook.translation.values, hide={key:'show',value:'0'}, bg=new G(new OffscreenCanvas(w,h),M.lib.still);
        for(const [name,s,ay,to] of [['one',112,1,3],['two',5,74,4],['long',2,255,24]]){ const cap={...M.doc.manualCaptions[0],surah:s,ayah:ay,startWord:0,endWord:to};
          const ink=async ()=>{ M.touchLook(); let b; for(let k=0;k<2;k++){ bg.render({doc:bare,time:3,picture:null,pictureSize:[1,1],serial:0,back:'#000000',caption:cap,local:null}); await new Promise(r=>setTimeout(r,250)); } bg.render({doc:bare,time:3,picture:null,pictureSize:[1,1],serial:0,back:'#000000',caption:cap,local:null}); b=new Uint8Array(w*h*4); bg.gl.readPixels(0,0,w,h,bg.gl.RGBA,bg.gl.UNSIGNED_BYTE,b); return b };
          const both=await ink(), rows=new Set(bg.layout.tr.pieces.map(q=>q.line)).size; tr.push(hide); const arabic=await ink(); tr.pop();
          const box=f=>{ let x0=w,x1=-1,y0=h,y1=-1; for(let y=0;y<h;y++)for(let x=0;x<w;x++) if(f((y*w+x)*4)){ x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,h-1-y); y1=Math.max(y1,h-1-y) } return [x0/w,x1/w,y0/h,y1/h] };
          texts.push([n,name,rows,box(i=>arabic[i]>60),box(i=>Math.abs(both[i]-arabic[i])>60),wide/100,high/100]); }
        M.touchLook(); A.dispose(); B.dispose(); bg.dispose(); }
      // its parts on their own: faded colours, a fade to a colour between clips, the end of the video
      { const w=320,h=180,A=new G(new OffscreenCanvas(w,h),M.lib.still), clips=M.doc.videoClips.map(c=>({...c,transition:'',transitionLength:1})), bare={...M.doc,elements:[],overlays:[],videoClips:clips}, mean=(d,t)=>{ A.render({doc:d,time:t,...pic,caption:null,local:null}); const p=new Uint8Array(w*h*4); A.gl.readPixels(0,0,w,h,A.gl.RGBA,A.gl.UNSIGNED_BYTE,p); let lo=255,hi=0; for(let i=0;i<p.length;i+=4){ lo=Math.min(lo,p[i]); hi=Math.max(hi,p[i]) } return [lo,hi] };
        const cut=clips[1].timelineStart, end=clips[1].timelineStart+clips[1].sourceOut-clips[1].sourceIn; M.touchLook();
        out.parts={plain:mean(bare,2), faded:mean({...bare,overlays:[{type:'fxFaded',enabled:true,values:{values:[]}}]},2), cut:mean({...bare,videoClips:[clips[0],{...clips[1],transition:'colour',transitionColour:'#804020'}]},cut), before:mean({...bare,ends:{fadeIn:1,fadeOut:1,colour:'#804020',textApart:false}},2), start:mean({...bare,ends:{fadeIn:1,fadeOut:1,colour:'#804020',textApart:false}},0), end:mean({...bare,ends:{fadeIn:1,fadeOut:1,colour:'#804020',textApart:false}},end)}; A.dispose(); }
      { const w=640,h=360, A=new G(new OffscreenCanvas(w,h),M.lib.still), B=new G(new OffscreenCanvas(w,h),M.lib.still); B.fixed=true; const one=(type,v)=>({...M.doc,elements:[],overlays:[{type,enabled:true,values:{values:Object.entries(v).map(([key,value])=>({key,value}))}}]}), get=(x,d)=>{ x.render({doc:d,time:2,...pic,caption:null,local:null}); const p=new Uint8Array(w*h*4); x.gl.readPixels(0,0,w,h,x.gl.RGBA,x.gl.UNSIGNED_BYTE,p); return p }, off=(a,b)=>a.reduce((m,v,i)=>Math.max(m,Math.abs(v-b[i])),0); M.touchLook();
        const film=get(A,one('fxOldFilm',{fade:'0',grain:'0',flicker:'0',cuts:'Off',ending:'Off'})), frame=get(A,one('fxFilmFrame',{x:'-1'})), plain=get(A,{...M.doc,elements:[],overlays:[]}); out.frame={film:off(film,frame),fast:off(frame,get(B,one('fxFilmFrame',{x:'-1'}))),faded:off(get(A,one('fxFaded',{})),get(B,one('fxFaded',{}))),plain:off(plain,frame)}; A.dispose(); B.dispose(); }
      const {parts,frame}=out; delete out.parts; delete out.frame; return {out,nums,texts,parts,frame};`);
    console.log(JSON.stringify(r.parts)); for (const k of ['cut', 'start', 'end']) assert.ok(r.parts[k].every(v => Math.abs(v - 128) <= 1), k + ' is the colour'); assert.deepEqual(r.parts.before, r.parts.plain); assert.ok(r.parts.faded[0] >= 40 && r.parts.faded[1] <= 168, 'faded colours');
    console.log('film frame:', JSON.stringify(r.frame)); assert.ok(r.frame.film <= 1, 'Film frame = the window of Old film'); assert.ok(r.frame.fast <= 2 && r.frame.faded <= 2, 'the export looks the same'); assert.ok(r.frame.plain > 40);
    for (const [n, name, rows, a, t, wide, high] of r.texts) {
      console.log(`${n} ${name}: ${rows} line(s), Arabic x ${a.slice(0, 2).map(v => v.toFixed(3))} y ${a.slice(2).map(v => v.toFixed(3))}, translation x ${t.slice(0, 2).map(v => v.toFixed(3))} y ${t.slice(2).map(v => v.toFixed(3))}`);
      if (name !== 'long') assert.equal(rows, name === 'one' ? 1 : 2, n + ' ' + name + ': lines');
      assert.ok(a[3] < t[2], n + ' ' + name + ': the translation lies on the Arabic text');
      for (const b of [a, t]) assert.ok(b[0] > (1 - wide) / 2 + 0.02 && b[1] < (1 + wide) / 2 - 0.03 && b[2] > (1 - high) / 2 + 0.02 && b[3] < (1 + high) / 2 - 0.02, n + ' ' + name + ': outside the window');
    }
    for (const [k, v] of Object.entries(r.out)) writeFileSync(join(out, 'film-' + k + '.png'), Buffer.from(v.split(',')[1], 'base64'));
    console.log(r.nums.map(x => `${x[0]}: corner ${x[1]}, darkest inside ${x[2]}, preview/export ${x[3]}, edge moved ${x[4]}, at a cut ${x[5]}`).join('\n'));
    for (const [n, corner, dark, far, moved, cut, error] of r.nums) { assert.equal(error, 0, n); assert.ok(corner <= 6, n + ': the frame is dark'); assert.ok(dark >= 32, n + ': no black inside'); assert.ok(far <= 2, n + ': the export looks the same'); assert.ok(moved > 0, n + ': the edge shakes'); assert.ok(cut < 65, n + ': faded away at the cut'); }
  },
  // Transition window: fade to a colour between clips, fade in and out of the whole video; undo, reopening, and what is in the exported file.
  async fades_file({ js, begin, add, cdp, until, click, wait, shot }) {
    await begin(); await add(['a.mp4', 'b.mp4']); await wait(300);
    const open = async i => { await js(`ayah.select(ayah.doc.videoClips[${i}].id)`); await click('Transition'); await until(`document.querySelector('dialog[open]')`, 'window'); }, done = async () => { await click('Done'); await until(`!document.querySelector('dialog[open]')`, 'closed'); };
    const names = () => js(`return document.querySelector('dialog[open]').innerText`), set = (name, v) => js(`const r=[...document.querySelectorAll('dialog[open] .row')].find(e=>e.textContent.includes(${JSON.stringify(name)})), i=r.querySelector('input[type=range]'); i.value=${v}; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true}));`), ends = () => js('return [ayah.doc.ends.fadeIn,ayah.doc.ends.fadeOut,ayah.doc.videoClips[1].transition]');
    await open(0); const first = await names(); assert.ok(/Fade in at start/.test(first) && !/Fade out at end|Into this clip/.test(first), first); await set('Fade in at start', 1); await shot('fades-file-first'); await done(); assert.deepEqual(await ends(), [1, 0, '']);
    await open(1); const last = await names(); assert.ok(/Fade out at end/.test(last) && /Into this clip/.test(last) && !/Fade in at start/.test(last), last); await click('Fade to colour'); await set('Length', 1); await set('Fade out at end', 1); await shot('fades-file-last'); await done(); assert.deepEqual(await ends(), [1, 1, 'colour']);
    await js('ayah.undo()'); assert.deepEqual(await ends(), [1, 0, ''], 'undo'); await js('ayah.redo()'); assert.deepEqual(await ends(), [1, 1, 'colour'], 'redo'); await wait(1500);
    await cdp('Page.reload'); await until(`document.querySelector('.project-open')`, 'home'); await js(`document.querySelector('.project-open').click()`); await until('window.ayah?.doc', 'opened again'); await wait(500); assert.deepEqual(await ends(), [1, 1, 'colour'], 'kept');
    await js(`window.done=null; ayah.testExport(720,25).then(async r=>{const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));window.done={data:btoa(s)}},e=>{window.done={error:e.stack||e.message}})`); await until('window.done', 'export', 100000);
    const r = await js('return window.done'), file = join(out, 'fades-file.mp4'); assert.ok(!r.error, r.error); writeFileSync(file, Buffer.from(r.data, 'base64'));
    const all = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=32:18', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e8 }), at = k => { const p = all.subarray(k * 1728, (k + 1) * 1728); return [Math.min(...p), Math.max(...p)]; }, n = all.length / 1728;
    const see = { start: at(0), middle: at(75), cut: at(150), second: at(180), end: at(n - 1) }; console.log(n + ' pictures', JSON.stringify(see));
    assert.ok(see.start[1] < 12 && see.end[1] < 24, 'black at both ends'); assert.ok(see.cut[0] > 28 && see.cut[1] < 56, 'warm grey at the cut'); assert.ok(see.middle[1] > 150 && see.second[1] > 150, 'whole in between');
  },
  // The Transition tool with one clip and with two: its rows, nothing cut off, the preview goes to the fade, one undo step, still there after a reload.
  async fades({ js, shot, size, until, click, add, begin, wait, cdp }) {
    const phone = part === 'fades', at = phone ? 'phone' : 'pc', see = name => shot(`fades-${at}-${name}`), rows = () => js(`return [...document.querySelectorAll('dialog .label')].filter(e=>e.offsetParent).map(e=>e.textContent)`);
    const open = async i => { await js(`ayah.select(ayah.doc.videoClips[${i}].id)`); await click('Transition'); await wait(150); }, still = () => until(`[...ayah.player.lanes.values()].every(l=>!l.el.seeking)`, 'the picture is there');
    const put = (name, v) => js(`const s=document.querySelector('dialog input[aria-label="${name}"]'); s.value=${v}; s.dispatchEvent(new Event('input',{bubbles:true}));`), pick = (name, label) => js(`const r=[...document.querySelectorAll('dialog .row')].find(r=>r.querySelector('.label').textContent==='${name}'); [...r.querySelectorAll('button')].find(b=>b.textContent==='${label}').click()`);
    const colour = (name, hex) => js(`const l=[...document.querySelectorAll('dialog .colour-line')].find(b=>b.textContent.includes('${name}')); l.click(); const f=l.closest('.colour').querySelector('input.field'); f.value='${hex}'; f.dispatchEvent(new Event('change')); l.click();`);
    const fits = async name => assert.deepEqual(await js(`const m=document.querySelector('dialog').getBoundingClientRect(), out=[]; if(m.left<0||m.right>innerWidth||m.top<0||m.bottom>innerHeight) out.push('the dialog'); const b=document.querySelector('dialog .modal-body'); if(b.scrollWidth>b.clientWidth+1) out.push('sideways'); if(b.scrollHeight>b.clientHeight+1) out.push('has to be scrolled'); for(const e of document.querySelectorAll('dialog *')){ if(!e.offsetParent||e.closest('svg')) continue; const r=e.getBoundingClientRect(); if(r.width&&(r.left<m.left||r.right>m.right+1)) out.push(e.className+' '+e.textContent); if(e.matches('.label')&&r.height>27) out.push('two lines '+e.textContent); if(e.matches('.label,.value,button')&&e.scrollWidth>e.clientWidth+1) out.push('cut '+e.textContent) } return out`), [], name), time = () => js('return +ayah.player.time.toFixed(2)'), doc = () => js('return JSON.stringify([ayah.doc.videoClips,ayah.doc.ends])');
    const START = 'Fade in at start', END = 'Fade out at end', BOTH = ['Start/end colour', 'Start/end affects'], INTO = ['Into this clip', 'Length', 'Apply to'];
    await size(...(phone ? [390, 844, true] : [1366, 768, false])); await begin(); await add(['a.mp4']);
    let was = await doc(); await open(0); assert.deepEqual(await rows(), [START, END, ...BOTH]); await fits('one clip'); await see('one-clip');
    await put(START, 1); assert.equal(await time(), 0.5); await colour('Start/end colour', '#804020'); assert.equal(await time(), 0.5, 'only the start fades: its colour is seen there');
    await put(END, 2); assert.equal(await time(), 5); await pick('Start/end affects', 'Video only'); assert.equal(await time(), 5); await still(); await wait(300); await see('one-clip-set'); await click('Done');
    assert.deepEqual(await js('return ayah.doc.ends'), { fadeIn: 1, fadeOut: 2, colour: '#804020', textApart: true });
    const set = await doc(); await click('Undo'); assert.equal(await doc(), was, 'one step takes all of it back'); await click('Redo'); assert.equal(await doc(), set); await click('Undo');
    await add(['b.mp4']); was = await doc(); await open(0); assert.deepEqual(await rows(), [START, ...BOTH], 'the first of two'); await fits('first of two'); await see('first'); await put(START, 1); assert.equal(await time(), 0.5); await click('Done');
    await open(1); assert.deepEqual(await rows(), [...INTO, END, ...BOTH], 'the last of two'); await fits('last of two'); await see('last');
    for (const k of ['Flash', 'Dip to black', 'Glitch', 'Fade to colour', 'None', 'Fade to colour']) { await pick('Into this clip', k); assert.equal((await rows()).includes('Fade colour'), k === 'Fade to colour', k); assert.equal(await time(), 6); } await fits('with its colour');
    await put('Length', 2); await colour('Fade colour', '#205080'); assert.equal(await time(), 6); await still(); await wait(300); await see('last-colour'); await put(END, 1); assert.equal(await time(), 8.5); await js(`document.querySelector('dialog .colour-line').click()`); await wait(100); await see('last-picker'); await js(`document.querySelector('dialog .colour-line').click()`); await click('Done');
    const c = await js('return ayah.doc.videoClips[1]'); assert.deepEqual([c.transition, c.transitionLength, c.transitionColour], ['colour', 2, '#205080']);
    for (const [n, t] of [['start', 0.4], ['cut-before', 5.4], ['cut', 6], ['cut-after', 6.5], ['end', 8.6]]) { await js(`ayah.player.seekTo(${t})`); await still(); await wait(400); await see('preview-' + n); }
    await js(`ayah.player.seekTo(2)`); await click('Back to all tools').catch(() => js(`ayah.select(null)`)); await click('Effects'); await wait(400); await see('effect-boxes');
    for (const [name, type] of [['Old film', 'fxFilmLook'], ['Faded colours', 'fxFaded']]) { const tap = () => js(`[...document.querySelectorAll('.tile')].find(b=>b.textContent.trim()==='${name}').click()`); await tap(); assert.deepEqual(await js(`return ayah.doc.overlays.filter(o=>o.enabled).map(o=>o.type)`), [type]); await still(); await wait(900); await see('effect-' + type); await tap(); }
    // a frame: from the Text section, closed with one slider, still there after the reload below
    if (phone) { await click('Close'); await wait(200); } await click('Others'); await wait(200); await click('New frame'); await wait(300); assert.equal(await js(`return document.querySelector('.part-head h3').textContent`), 'Frame'); assert.deepEqual(await js(`return [ayah.doc.overlays.filter(o=>o.enabled).map(o=>o.type),ayah.thing]`), [['fxFilmFrame'], 'fx:fxFilmFrame']);
    // its sliders and grips: the one under the finger is never built anew, the others follow, no grips over the picture meanwhile
    const moved = await js(`const W=ms=>new Promise(r=>setTimeout(r,ms)), s=[...document.querySelectorAll('.panel-body .slider')], all=s.find(x=>x.ariaLabel==='All sides'), wide=s.find(x=>x.ariaLabel==='Width'), was=+wide.value, box=document.querySelector('.frames'), out=[];
      for(let i=0;i<10;i++){ all.value=6+i; all.dispatchEvent(new Event('input',{bubbles:true})); await W(30); } out.push(all.isConnected,getComputedStyle(box).visibility,+wide.value<was); all.dispatchEvent(new Event('change',{bubbles:true})); await W(50); out.push(getComputedStyle(box).visibility);
      const g=document.querySelector('.frame.on .s'), r=g.getBoundingClientRect(), x=r.x+20, y=r.y+20, P=(t,y)=>g.dispatchEvent(new PointerEvent(t,{bubbles:true,cancelable:true,pointerId:1,button:0,buttons:1,clientX:x,clientY:y})), high=s.find(x=>x.ariaLabel==='Height'), h0=+high.value, keep=Element.prototype.setPointerCapture; Element.prototype.setPointerCapture=()=>{};
      P('pointerdown',y); for(let i=1;i<=10;i++){ P('pointermove',y-i*4); await W(30); } await W(200); out.push(high.isConnected,+high.value<h0,getComputedStyle(g).opacity); P('pointerup',y-40); Element.prototype.setPointerCapture=keep; await W(100); out.push(getComputedStyle(g).opacity); return out`);
    assert.deepEqual(moved, [true, 'hidden', true, 'visible', true, true, '0', '1']);
    await still(); await wait(500); await see('frame');
    await wait(900); const saved = await doc(); await cdp('Page.reload'); await until(`document.querySelector('.project-open')`, 'project list'); await js(`document.querySelector('.project-open').click()`); await until('window.ayah', 'opened again'); assert.equal(await doc(), saved, 'still there after a reload');
  },
  async fades_pc(t) { await PARTS.fades(t); },
  // The file has the same fades as the preview: on video and text, on the video only, with a sound that goes on after the video, and with Film frame + Faded colours.
  async fades_export({ js, begin, add, until, wait, caption }) {
    await begin(); await add(['a.mp4', 'b.mp4', 'c.mp3']); // two clips of 3 s, a caption all the time
    await js(caption + `const [a,b]=d.videoClips; a.sourceOut=3; b.timelineStart=3; d.manualCaptions=[{...d.manualCaptions[0],start:0,end:3},{...d.manualCaptions[1],id:'second',mediaId:b.id,start:0,end:3}]; Object.assign(b,{transition:'colour',transitionLength:1,transitionColour:'#204080'}); d.ends={fadeIn:1,fadeOut:1,colour:'#806020',textApart:false}; window.sound=d.audioClips[0]; d.captionBackdrop={kind:1,colour:{r:20,g:90,b:60},mediaAssetId:''}; ayah.pickThing(null); ayah.touchLook(); ayah.player.edited();`);
    for (const [name, edit, seconds] of [['all', `d.audioClips=[]`, 6], ['video-only', `d.audioClips=[]; d.ends.textApart=true; d.videoClips[1].textApart=true`, 6], ['long-sound', `sound.timelineStart=3; d.audioClips=[sound]; d.ends.textApart=false; d.videoClips[1].textApart=false`, 8], ['effects', `d.audioClips=[]; d.overlays=['fxFilmFrame','fxFaded'].map(type=>({type,enabled:true,values:{values:[]}}))`, 6]]) {
      await js(`const d=ayah.doc; ${edit}; ayah.touchLook(); ayah.player.edited(); window.done=null; ayah.testExport(720,25).then(async r=>{const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));window.done={data:btoa(s),seconds:r.seconds}},e=>{window.done={error:e.stack||e.message}})`);
      await until('window.done', 'export', 60000); const r = await js('return window.done'); assert.ok(!r.error, r.error); assert.ok(Math.abs(r.seconds - seconds) < 0.05, name + ' is ' + r.seconds + ' s'); const file = join(out, `fades-${name}.mp4`); writeFileSync(file, Buffer.from(r.data, 'base64'));
      const W = 320, H = 180, frames = [0, 8, 12, 40, 65, 70, 75, 80, 85, 110, 130, 138, 149, ...(seconds > 6 ? [165, seconds * 25 - 1] : [])], line = [];
      for (const k of frames) {
        await js(`ayah.player.seekTo(${k / 25 + 0.001})`); await until(`[...ayah.player.lanes.values()].every(l=>!l.el.seeking&&(l.el.tagName!=='VIDEO'||l.el.readyState>=2))`, 'sought'); await wait(120);
        const p = Buffer.from(await js(`ayah.redraw(); ayah.tick(performance.now()); const c=new OffscreenCanvas(${W},${H}).getContext('2d'); c.imageSmoothingQuality='high'; c.drawImage(ayah.canvas,0,0,${W},${H}); let s=''; for(const v of c.getImageData(0,0,${W},${H}).data) s+=String.fromCharCode(v); return btoa(s)`), 'base64');
        const f = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${k}),scale=${W}:${H}:flags=area,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1e7 });
        let sum = 0, a = [0, 0, 0], b = [0, 0, 0], light = [0, 0]; for (let i = 0; i < p.length; i++) if (i % 4 < 3) { sum += Math.abs(p[i] - f[i]); a[i % 4] += p[i]; b[i % 4] += f[i]; if (i % 4 === 0) light = [Math.max(light[0], p[i]), Math.max(light[1], f[i])]; }
        const n = W * H; line.push({ second: k / 25, preview: a.map(v => Math.round(v / n)).join(' '), file: b.map(v => Math.round(v / n)).join(' '), apart: +(sum / n / 3).toFixed(1), lightest: light.join(' / ') });
      }
      console.log(name); console.table(line);
      assert.deepEqual(line.filter(x => x.apart > 4), [], name + ': the file differs from the preview');
      for (const x of line.slice(12)) assert.ok(x.file.split(' ').every((v, i) => Math.abs(v - [128, 96, 32][i]) <= 4), `${name}: faded out where the video ends, and stays so (${x.file})`);
      const flat = [line[0], line[6]].map(x => +x.lightest.split(' / ')[1]); for (const v of flat) assert.ok(name === 'video-only' ? v > 200 : v < 140, `${name}: the text ${name === 'video-only' ? 'stays' : 'fades too'} (${v})`);
    }
  },
  // The fast way of drawing gives the exported picture of the long way.
  async same({ js, begin, add, caption, until, wait }) {
    await begin(); await add(['a.mp4']); await js(caption + `ayah.player.seekTo(1.2)`); await until(`ayah.player.picture()&&!ayah.player.lanes.values().next().value.el.seeking`, 'first frame'); await wait(600);
    await js(`const keep=structuredClone(ayah.doc); ayah.testTemplate(); window.tpl=structuredClone(ayah.doc); Object.assign(ayah.doc,keep); ayah.touchLook(); await ayah.lib.builtIn('builtin:flower'); await new Promise(r=>setTimeout(r,1500));`);
    const r = await js(`const M=ayah, pic=M.rawPicture(), G=M.gpu.constructor, w=1280, h=720, one=()=>new G(new OffscreenCanvas(w,h),M.lib.still), A=one(), B=one(), out=[]; A.slowWay=true; B.fixed=true;
      const read=(x,doc,t)=>{ x.render({doc,time:t,...pic,caption:M.doc.manualCaptions[0],local:null}); const g=x.gl,p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); return p };
      const mask=(shape,invert)=>({shape,x:.6,y:.4,w:.5,h:.6,angle:0,feather:.3,round:.2,opacity:1,invert,sides:5});
      const cases=[['TEMPLATE',{}],['ALL BUT SNOW',{}],['nvGlow',{}],['nvGlow',{scattering:'10',low:'0.05',intensity:'3',color:'#A67CFF'}],['nvSnowFlake',{}],['nvSnowFlake',{scale:'0.5',size:'0.8',amount:'0.6',turbulence:'2'}],['nvFireFlies',{}],['nvFireFlies',{flash:'On',size:'3',amount:'30'}],['nvHeatWave',{}],['nvHeatWave',{amplitude:'0.025'}],['nvHeatWave',{amplitude:'1',scale:'2'}],['nvWater',{}],['nvRaindropPro',{}],['nvRaindropPro',{enable_dynamic:'On',strength2:'1',rotation:'40'}],['nvRaindropPro',{},mask('ellipse',true)],['nvGlow',{},mask('ellipse',false)],['nvStarChain',{}],['nvStarChain',{amount:'20',line:'1',enable_moon:'On',offset:'0.3'}],['nvSmoke',{}],['nvSmoke',{blend_mode:'Add',complexity:'10',speed:'4'}],['nvRGBBlur',{}],['nvDirectionalBlur',{}],['nvSpinBlur',{}],['nvRayBlur',{},mask('ellipse',false)],['nvCrossBlur',{}],['nvRays2',{}],['nvLightRays',{}],['nvGlitchPrism',{}],['nvGlitch1',{}],['nvInvert',{},mask('rect',false)],['nvSnowFlake',{},mask('ellipse',false)],['nvHeatWave',{},mask('ellipse',true)]];
      for(const [type,val,m] of cases){ let far=0, sum=0, many=0, lightA=0, lightB=0; const bare={...M.doc,elements:[],overlays:[]}; for(const t of [0.4,3.3,7.9]){ const doc=type==='TEMPLATE'?window.tpl:type==='ALL BUT SNOW'?{...window.tpl,overlays:window.tpl.overlays.filter(o=>o.type!=='nvSnowFlake')}:{...M.doc,elements:[],overlays:[{type,enabled:true,values:{values:Object.entries(val).map(([key,value])=>({key,value}))},mask:m}]}; M.touchLook(); if(m){ A.slowWay=true } const a=read(A,doc,t), b=read(B,doc,t); for(let i=0;i<a.length;i++){ const d=Math.abs(a[i]-b[i]); if(d>far)far=d; sum+=d*d; if(d>8)many++; lightA+=a[i]; lightB+=b[i] } const p0=read(A,bare,t); for(let i=0;i<p0.length;i++){ lightA-=p0[i]; lightB-=p0[i] } } const mse=sum/(3*w*h*4); out.push([type+(m?' '+m.shape+(m.invert?' inverted':''):'')+' '+JSON.stringify(val),far,mse?+(10*Math.log10(65025/mse)).toFixed(1):99,+(100*many/(3*w*h*4)).toFixed(3),+(lightB/(lightA||1)).toFixed(3)]) } window.shots=[]; for(const g of [A,B]) for(const t of [2,2.5]){ const doc={...M.doc,elements:[],overlays:[{type:'nvStarChain',enabled:true,values:{values:[]}}]}; M.touchLook(); g.render({doc,time:t,...pic,caption:null,local:null}); const c=document.createElement('canvas'); c.width=640;c.height=360; c.getContext('2d').drawImage(g.canvas,0,0,640,360); shots.push(c.toDataURL('image/png')) } A.dispose(); B.dispose(); return out`);
    (await js('return window.shots')).forEach((u, i) => writeFileSync(join(out, `stars-${i}.png`), Buffer.from(u.split(',')[1], 'base64')));
    console.log(r.map(x => x[0] + ': furthest ' + x[1] + ' of 255, ' + x[2] + ' dB, ' + x[3] + '% off by more than 8, light x' + x[4]).join('\n'));
    assert.deepEqual(r.filter(x => (/^(nvSnowFlake|nvStarChain|TEMPLATE)/.test(x[0]) ? Math.abs(x[4] - 1) > 0.1 : x[2] < 45)) // flakes and stars stand a little differently (rounding of their random numbers): as many as before
      .map(x => x[0]), [], 'another picture');
  },
  // A clip that was split plays on over the cut without a stop, captions on both sides, in the exported file too.
  async parts({ js, begin, add, caption, wait, cdp }) {
    for (const kind of ['video', 'sound']) {
      if (kind === 'sound') { await wait(900); await cdp('Page.reload'); await wait(2500); }
      await begin(); await add([kind === 'video' ? 'a.mp4' : 'c.mp3']);
      await js(kind === 'video' ? caption : caption.replace('d.videoClips[0]', 'd.audioClips[0]').replace('cap(3,3,1,4,5.8)', 'cap(3,3,1,4,4.9)'));
      for (const how of ['split', 'piece taken out']) {
        await js(`const d=ayah.doc, l=()=>d.${kind === 'video' ? 'video' : 'audio'}Clips; ayah.player.seekTo(2.5); ayah.select(l()[0].id);`); await wait(200);
        if (how === 'split') await js(`document.querySelector('.tools [title="Split"], .tools button:nth-child(2)'); [...document.querySelectorAll('.tools button')].find(b=>b.textContent==='Split').click()`);
        else await js(`const d=ayah.doc, l=d.${kind === 'video' ? 'videoClips' : 'audioClips'}; l[1].sourceIn+=0.8; ayah.player.edited();`);
        const r = await js(`const M=ayah, P=M.player, out=[], clips=[...M.doc.videoClips,...M.doc.audioClips]; M.select(null); P.seekTo(1.2); await new Promise(r=>setTimeout(r,500)); P.play(); const t0=performance.now(); let last=P.time, at=performance.now(), stop=0, before='', after='', heard=0; const els=new Set();
          while(P.time<3.9&&performance.now()-t0<9000){ await new Promise(r=>requestAnimationFrame(r)); const n=performance.now(); if(P.time>last){ if(P.time>1.6) stop=Math.max(stop,n-at); last=P.time; at=n } const c=M.shown().c; if(P.time>2.1&&P.time<2.45) before=c?.id??'none'; if(P.time>2.7&&P.time<3.4) after=c?c.surah+':'+c.ayah:'none'; for(const l of P.lanes.values()) if(l.started) els.add(l.el); } const lead=[...P.lanes.values()].find(l=>l.started), off=lead?lead.clip.timelineStart+lead.el.currentTime-lead.clip.sourceIn-P.time:9; P.pause(); return {parts:clips.length,stop:Math.round(stop),before,after,players:els.size,off:+off.toFixed(2),end:+P.time.toFixed(1)}`);
        console.log(kind, how, JSON.stringify(r));
        assert.equal(r.parts, 2); assert.ok(r.before !== 'none' && r.after !== 'none' && r.after, 'captions on both sides'); assert.ok(r.stop < 180, 'the clock stood still for ' + r.stop + ' ms'); assert.ok(Math.abs(r.off) < 0.12, 'sound and clock'); if (how === 'split') assert.equal(r.players, 1);
      }
      const seen = await js(`const M=ayah; M.doc.overlays=[]; const r=await M.testExport(720,25), v=document.createElement('video'); v.muted=true; v.src=URL.createObjectURL(r.blob); await new Promise(y=>v.onloadeddata=y); const lit=async t=>{ v.currentTime=t; await new Promise(y=>v.onseeked=y); const c=new OffscreenCanvas(320,180).getContext('2d'); c.drawImage(v,0,0,320,180); const p=c.getImageData(0,0,320,180).data; let n=0; for(let i=0;i<p.length;i+=4) n+=p[i]>235&&p[i+1]>235&&p[i+2]>235; return n }; return [await lit(1),await lit(3)]`);
      console.log(kind, 'white points of the text in the file before and after the cut', seen.join(' ')); assert.ok(seen[0] > 40 && seen[1] > 40, 'captions in the file on both sides');
    }
  },
  // The lighter preview of a slow device: every effect still looks like itself, the text stays sharp, the pace settles.
  async pace({ js, begin, add, caption, until, wait }) {
    await begin(); await add(['a.mp4']); await js(caption + `ayah.player.seekTo(1.2)`); await until(`ayah.player.picture()&&!ayah.player.lanes.values().next().value.el.seeking`, 'first frame'); await wait(800);
    const r = await js(`const M=ayah, pic=M.rawPicture(), c=new OffscreenCanvas(960,540), G=new M.gpu.constructor(c,M.lib.still), g=G.gl, w=960, h=540, cap=M.doc.manualCaptions[0], out=[];
      const read=(doc,detail)=>{ G.detail=detail; G.render({doc,time:3,...pic,caption:cap,local:null}); const p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); return p };
      const small=p=>{ const o=[]; for(let y=0;y<h;y+=12)for(let x=0;x<w;x+=12){ let s=[0,0,0]; for(let j=0;j<12;j++)for(let i=0;i<12;i++){ const q=((y+j)*w+x+i)*4; s[0]+=p[q]; s[1]+=p[q+1]; s[2]+=p[q+2] } o.push(s[0]/144,s[1]/144,s[2]/144) } return o };
      const edge=p=>{ let e=0; for(let y=1;y<h;y+=2)for(let x=1;x<w;x++){ const i=(y*w+x)*4+1; e+=(p[i]-p[i-4])**2 } return e };
      for(const d of M.testEffects()){ if(d.type.startsWith('text')) continue; const doc={...M.doc,elements:[],overlays:[{type:d.type,enabled:true,values:{values:Object.entries(d.sample).map(([key,value])=>({key,value}))}}]}; M.touchLook(); const a=read(doc,1), b=read(doc,.36), A=small(a), B=small(b); let n=0; for(let i=0;i<A.length;i++) n+=Math.abs(A[i]-B[i]); out.push([d.type,+(n/A.length).toFixed(1),+(edge(b)/Math.max(1,edge(a))).toFixed(2)]) } G.dispose(); return out`);
    console.log(r.map(x => x.join(' ')).join(' | '));
    assert.deepEqual(r.filter(x => x[1] > 12).map(x => x[0]), [], 'looks like another effect');
    const p = await js(`const P=ayah.pace.constructor, p=new P(true); p.use('a,b'); const from=p.level; p.start(); const cost=[400,300,120,60,50,38,30,25,20]; let n=0; while(n<200){ n++; const l=p.level; p.drew(cost[l]); } const at=p.level; for(let i=0;i<400;i++) p.drew(cost[p.level]); const q=new P(true); q.use('a,b,c,d,e,f,g,h,i'); const low=q.level; for(let i=0;i<400;i++) q.drew([400,300,120,60,40,33,30,25,20][q.level]); return [from,at,p.level,low,q.level]`);
    assert.deepEqual(p, [3, 5, 5, 6, 4]); // steps down until it runs, climbs from too low to the best that runs
  },
  // Playback never gets soft: at every pace the canvas keeps the screen's sharpness and each effect leaves the picture as sharp as at full quality.
  async clear({ js, begin, add, caption, until, wait }) {
    await begin(); await add(['a.mp4']); await js(caption + `ayah.player.seekTo(1.2)`); await until(`ayah.player.picture()&&!ayah.player.lanes.values().next().value.el.seeking`, 'first frame'); await wait(800);
    const r = await js(`const M=ayah, pic=M.rawPicture(), G=new M.gpu.constructor(new OffscreenCanvas(640,360),M.lib.still), g=G.gl, w=640, h=360, cap=M.doc.manualCaptions[0], out=[];
      const read=(doc,detail)=>{ G.detail=detail; G.render({doc,time:3,...pic,caption:cap,local:null}); const p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); return p };
      const edge=p=>{ let e=0; for(let y=1;y<h;y+=2)for(let x=1;x<w;x++){ const i=(y*w+x)*4+1; e+=(p[i]-p[i-4])**2 } return e };
      const mask={shape:'rect',x:.25,y:.5,w:.3,h:.5,angle:0,feather:0,round:0,opacity:1,invert:false,sides:5}; // the right half is outside it
      for(const d of M.testEffects()){ if(d.type.startsWith('text')) continue; const doc=m=>({...M.doc,elements:[],overlays:[{type:d.type,enabled:true,mask:m,values:{values:Object.entries(d.sample).map(([key,value])=>({key,value}))}}]});
        M.touchLook(); const full=edge(read(doc(),1)), soft=[.36,.2].map(x=>+(edge(read(doc(),x))/Math.max(1,full)).toFixed(2));
        M.touchLook(); const a=read(doc(mask),1), b=read(doc(mask),.2); let n=0; for(let y=0;y<h;y++)for(let x=w*.55|0;x<w;x++){ const i=(y*w+x)*4; if(Math.abs(a[i]-b[i])>6||Math.abs(a[i+1]-b[i+1])>6||Math.abs(a[i+2]-b[i+2])>6) n++ } out.push([d.type,soft,+(n/(w*h*.45)).toFixed(3)]) } G.dispose(); return out`);
    console.log(r.map(x => `${x[0]} ${x[1].join('/')} outside ${x[2]}`).join('\n'));
    const sizes = await js(`const M=ayah; M.doc.overlays=[{type:'nvGlow',enabled:true,values:{values:[]}}]; M.touchLook(); M.player.play(); const out=[]; for(let i=1;i<20;i++){ M.pace.level=Math.min(i,M.pace.constructor.last); M.tick(performance.now()); const b=M.canvas.getBoundingClientRect(), s=Math.min(devicePixelRatio,1080/Math.min(b.width,b.height)); out.push(+(M.canvas.width/b.width/s).toFixed(2)) } M.player.pause(); return out`);
    console.log('canvas points per screen point at each pace:', sizes.join(' '));
    assert.deepEqual(r.filter(x => x[0] !== 'nvFillColor' && Math.min(...x[1]) < 0.88).map(x => x[0]), [], 'softer while playing');
    assert.deepEqual(r.filter(x => x[2] > 0.002).map(x => x[0]), [], 'changes the picture outside its mask');
    assert.ok(sizes.every(x => x > 0.98), 'the canvas got coarser than the screen');
  },
  // How sharp the text stays under each effect (1 = as without), at several moments.
  async sharp({ js, begin, add, caption, until }) {
    await begin(); await add(['a.mp4']); await js(caption); await js(`ayah.player.seekTo(1.2)`); await until(`ayah.player.picture()&&!ayah.player.lanes.values().next().value.el.seeking`, 'first frame');
    const r = await js(`
      const M=ayah, g=M.gpu.gl, c=M.doc.manualCaptions[0]; M.doc.overlays=[{type:'nvGlitch1',enabled:true,values:{values:[]}}]; M.touchLook(); await new Promise(r=>setTimeout(r,500)); const fine=M.canvas.width/M.canvas.getBoundingClientRect().width; cancelAnimationFrame(M.raf); const w=M.canvas.width, h=M.canvas.height;
      const read=t=>{M.gpu.render({doc:M.doc,time:t,picture:null,pictureSize:[1,1],serial:0,back:'#000000',caption:c,local:null});const p=new Uint8Array(w*h*4);g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p);let e=0,s=0;for(let y=1;y<h;y++)for(let x=1;x<w;x++){const i=(y*w+x)*4+1,d=Math.abs(p[i]-p[i-4]),v=Math.abs(p[i]-p[i-w*4]);e+=d*d+v*v;s+=d+v}return s?e/s:0};
      M.doc.overlays=[];M.touchLook();const plain=read(1.2),out=[];
      for(const d of M.testEffects()){M.doc.overlays=[{type:d.type,enabled:true,values:{values:[]}}];M.touchLook();const row=[];for(const blur of ['On','Off']){if(!/Glitch/.test(d.type))break;M.doc.overlays[0].values.values=[{key:'blur',value:blur}];M.touchLook();const v=[];for(let t=0.1;t<3;t+=0.21)v.push(read(t)/plain);v.sort((a,b)=>a-b);row.push(blur+' '+v[v.length>>1].toFixed(2))}if(row.length)out.push(d.type+' '+row.join(' '))}
      return [w+'x'+h+' finer than the screen x'+fine.toFixed(2),...out]`);
    console.log(r.join('\n'));
  },
  // The water, ice and glass effects at another time and size, jumped to and played to: always the same picture.
  async water({ js, begin, add, until, caption, shot }) {
    await begin(); await add(['a.mp4']); await js(`ayah.player.seekTo(1.2)`); await until(`ayah.player.picture()&&!ayah.player.lanes.values().next().value.el.seeking`, 'first frame');
    const names = ['nvGlow', 'nvSmoke', 'nvWaterCaustics', 'nvWaterCaustics2', 'nvWaterCaustics3', 'nvIceCaustics', 'nvRipple', 'nvRipplePro', 'nvRandomRipples', 'nvWaterReflection3', 'nvFrost2', 'nvCrackedGlass', 'nvRaindropPro'];
    const r = await js(`
      const M=ayah, g=M.gpu.gl, w=M.canvas.width, h=M.canvas.height, out=[]; cancelAnimationFrame(M.raf); await new Promise(r=>setTimeout(r,800)); const pic=M.rawPicture();
      const read=(t,save)=>{const at=performance.now();M.gpu.render({doc:M.doc,time:t,...pic,caption:null,local:null});const p=new Uint8Array(w*h*4);g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p);read.ms=performance.now()-at;if(save){const c=document.createElement('canvas');c.width=480;c.height=Math.round(480*h/w);const b=new OffscreenCanvas(w,h),x=b.getContext('2d'),d=x.createImageData(w,h);for(let y=0;y<h;y++)d.data.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);x.putImageData(d,0,0);c.getContext('2d').drawImage(b,0,0,c.width,c.height);read.url=c.toDataURL('image/jpeg',.85)}return p};
      const diff=(a,b)=>{let n=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])>6||Math.abs(a[i+1]-b[i+1])>6||Math.abs(a[i+2]-b[i+2])>6)n++;return n/(a.length/4)};
      for(const type of ${JSON.stringify(names)}){ const d=M.testEffects().find(x=>x.type===type); M.doc.overlays=[{type,enabled:true,values:{values:Object.entries(d.sample).map(([key,value])=>({key,value}))}}]; M.touchLook(); read(0);
        const jump=read(4,true), url=read.url, seek=read.ms; read(0); for(let i=1;i<240;i++)M.gpu.render({doc:M.doc,time:i/60,...pic,caption:null,local:null}); const played=read(4), next=(read(4+1/60),read.ms), early=read(2);
        out.push([type,+diff(jump,played).toFixed(4),+diff(jump,early).toFixed(3),Math.round(seek),Math.round(next),url,g.getError()]); }
      return out;`);
    r.forEach(x => writeFileSync(join(out, 'water-' + x[0] + '.jpg'), Buffer.from(x[5].split(',')[1], 'base64')));
    // Glow lights the bright parts of the video and the letters alike, and its mask keeps it to one place
    await js(caption + `ayah.doc.overlays=[{type:'nvGlow',enabled:true,values:{values:[{key:'low',value:'0.4'}]},mask:{shape:'ellipse',x:.5,y:.6,w:.5,h:.6,angle:0,feather:.3,round:0,opacity:1,invert:false,sides:5}}]; ayah.touchLook(); ayah.raf=requestAnimationFrame(ayah.tick); ayah.redraw();`);
    await new Promise(r => setTimeout(r, 700)); await shot('glow-mask');
    const lit = await js(`const M=ayah, g=M.gpu.gl, w=M.canvas.width, h=M.canvas.height, one=M.doc.overlays, at=()=>{M.draw(); const p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); return p}, a=at(); M.doc.overlays=[]; M.touchLook(); const b=at(); M.doc.overlays=one; M.touchLook();
      let inside=0, outside=0; for(let y=0;y<h;y+=3)for(let x=0;x<w;x+=3){ const i=(y*w+x)*4, d=a[i+1]-b[i+1], q=Math.hypot((x/w-.5)/.25,((1-y/h)-.6)/.3); if(q<.7)inside+=d; else if(q>1.6)outside+=Math.abs(d) } return [inside,outside,w,M.canvas.getBoundingClientRect().width]`);
    console.log('glow inside its mask, outside:', lit.join(' ')); assert.ok(lit[0] > 20000 && lit[1] < lit[0] / 200, 'glow stays in its mask');
    console.log(r.map(x => `${x[0]} jumped/played differ ${x[1]}, moved ${x[2]}, ${x[3]} ms jump, ${x[4]} ms next`).join('\n'));
    assert.deepEqual(r.filter(x => x[1] > 0.004 || x[6]).map(x => x[0]), [], 'another picture when played than when jumped to');
    assert.deepEqual(r.filter(x => x[2] === 0).map(x => x[0]), ['nvGlow', 'nvFrost2'], 'stands still');
  },
  // The user's way through the app, on a phone and on a computer.
  async editor({ js, shot, size, until, click, add, begin, wait, cdp }) {
    await shot('home'); await begin(); await shot('empty');
    await add(['a.mp4', 'c.mp3']);
    assert.deepEqual(await js(`return [ayah.doc.videoClips.length,ayah.doc.audioClips.length,ayah.doc.metadata.aspectRatio,+ayah.player.end.toFixed(1)]`), [1, 1, 0, 6]);
    await wait(1500); await shot('timeline'); const fits = () => js(`return [...document.querySelectorAll('.editor button')].filter(b=>b.offsetParent&&!b.closest('.chips,.tiles')).filter(b=>{const r=b.getBoundingClientRect();return r.left<-1||r.right>innerWidth+1}).map(b=>b.textContent||b.title)`); assert.deepEqual(await fits(), [], 'cut off'); await size(330, 640, true); await wait(200); assert.deepEqual(await fits(), [], 'cut off on a tiny phone'); await size(390, 844, true); await wait(200);
    await js(`ayah.player.play()`); await until(`ayah.player.time>1.2`, 'one second played');
    const run = await js(`const p=ayah.player, el=[...p.lanes.values()].map(l=>l.el.currentTime); p.pause(); return [p.time,...el]`);
    console.log('played to', run.map(v => v.toFixed(2)).join(' '));
    assert.ok(run[0] > 0.6 && Math.abs(run[0] - run[1]) < 0.12, 'picture and clock together');
    // split, undo, redo
    await js(`ayah.player.seekTo(3); ayah.select(ayah.doc.videoClips[0].id)`); await click('Split');
    assert.equal(await js(`return ayah.doc.videoClips.length`), 2);
    await shot('split');
    await click('Undo'); assert.equal(await js(`return ayah.doc.videoClips.length`), 1);
    await js(`ayah.doc.audioClips[0].muted=true; ayah.select(ayah.doc.videoClips[0].id)`); await click('Captions');
    await until(`ayah.captions`, 'captions screen'); await until(`!ayah.captions.tap.finding`, 'finder gave up on a tone', 40000); assert.equal(await js('return ayah.captions.tap.target().book'), 0); await shot('tap-setup');
    await click('Choose the surah'); await wait(200); await shot('surah-list');
    await js(`[...document.querySelectorAll('.list-row')].find(r=>r.textContent.includes('Al-Fatihah')).click()`); await click('Start');
    await until(`ayah.player.playing&&ayah.player.time>0.3`, 'playing');
    for (let i = 0; i < 6; i++) { await wait(420); await js(`const b=document.querySelector('.tap-words .word.now'); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); b.click();`); }
    await shot('tapping'); await js(`ayah.player.pause()`);
    assert.equal(await js(`return ayah.doc.tapTakes[0].taps.length`), 6);
    // paused: a click adds too, an earlier word again = a repeat; undo takes them back
    for (const by of [0.6, 1.2]) { await js(`ayah.captions.seek(ayah.captions.tap.segments.at(-1).end+0.6,false)`); await wait(100); await js(by < 1 ? `const b=document.querySelector('.tap-words .word.now'); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); b.click();` : `document.querySelector('.tap-words .word').click()`); }
    assert.deepEqual(await js(`return ayah.doc.tapTakes[0].taps.map(x=>x.item.word)`), [0, 1, 2, 3, 4, 5, 6, 0]); await shot('tap-repeat');
    await click('Undo'); await click('Undo'); assert.equal(await js(`return ayah.doc.tapTakes[0].taps.length`), 6);
    await wait(150); await click('Done: make the captions'); await wait(500); await shot('captions-list');
    assert.equal(await js(`return ayah.doc.manualCaptions.length`), 6);
    await js(`const b=document.querySelector('.groups .size button:last-of-type'); document.querySelector('.groups [title="One word more"]').click(); document.querySelector('.groups [title="One word more"]').click();`);
    assert.deepEqual(await js(`return ayah.doc.manualCaptions.map(c=>c.endWord-c.startWord+1)`), [3, 1, 2]);
    await js(`ayah.captions.seek(ayah.doc.manualCaptions[0].start+0.2,false)`);
    for (const [tab, name] of [['Text', 'style'], ['Effects', 'fx'], ['Transition', 'transition'], ['Word by word', 'words'], ['Templates and presets', 'templates']]) { await click(tab); await wait(1100); await shot('tab-' + name); }
    await click('Text'); await click('Translation'); await click('Choose'); await wait(300);
    await js(`[...document.querySelectorAll('.list-row')].find(r=>/Saheeh/i.test(r.textContent)).click()`); await until(`ayah.layout?.tr`, 'translation shown'); await wait(900); await shot('translation');
    await click('Templates and presets'); await click('Purple flower'); await wait(1200); await shot('template');
    await size(1366, 768, false); await wait(700); await shot('desktop-captions');
    await click('Back to timeline'); await wait(500); await shot('desktop-timeline'); await click('Others'); await wait(200); await click('Surah'); await wait(900); await shot('desktop-text');
    // it is all still there after a reload
    await wait(900); const before = await js(`return JSON.stringify([ayah.doc.manualCaptions,ayah.doc.overlays,ayah.doc.elements])`);
    await cdp('Page.reload'); await until(`document.querySelector('.project-open')`, 'project list'); await js(`document.querySelector('.project-open').click()`); await until('window.ayah', 'opened again');
    assert.equal(await js(`return JSON.stringify([ayah.doc.manualCaptions,ayah.doc.overlays,ayah.doc.elements])`), before);
    assert.ok(await js(`return ayah.lib.has(ayah.doc.media[0].id)`));
  },
  // The same without the browser's own sound decoder and encoder, as in Safari before version 26.
  async export_old_safari(t) { await PARTS.export({ ...t, begin: async () => { await t.begin(); await t.js('delete window.AudioDecoder; delete window.AudioEncoder;'); } }); },
  // A real MP4: right size, length, frame rate, pictures in order, both sounds, captions on it.
  // Real mouse and touch input.
  async gestures({ js, begin, add, caption, until, click, cdp, wait, size, shot }) {
    await size(1366, 768, false); await begin(); await add(['a.mp4', 'b.mp4', 'c.mp3']); await wait(300);
    const box = q => js(`const r=document.querySelector('${q}').getBoundingClientRect();return [r.x,r.y,r.width,r.height]`);
    const mouse = async (x0, y0, x1, y1, hold = 0) => {
      const m = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
      await m('mousePressed', x0, y0); await wait(hold);
      for (let i = 1; i <= 8 && (x0 !== x1 || y0 !== y1); i++) { await m('mouseMoved', x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8); await wait(25); }
      await wait(120); await m('mouseReleased', x1, y1); await wait(120);
    };
    const [tx, ty, tw] = await box('.main-pane .timeline'), mid = tx + tw / 2, lane = ty + 54, at = t => js(`return ${tx}+ayah.timeline.x(${t})`);
    await mouse(mid - 200, ty + 200, mid - 248, ty + 200);                               // empty space: 48 px at 16 px/s = 3 s on
    assert.ok(Math.abs(await js('return ayah.player.time') - 3) < 0.15, 'scrub');
    await mouse(await at(1), lane, await at(1), lane);                                    // a click selects
    assert.equal(await js('return ayah.selected===ayah.doc.videoClips[0].id'), true);
    await mouse(await at(6) + 8, lane, await at(4) + 8, lane);                            // end grip: 2 s shorter, the next clip follows
    assert.deepEqual(await js('return ayah.doc.videoClips.map(c=>[+(c.sourceOut-c.sourceIn).toFixed(1),+c.timelineStart.toFixed(1)])'), [[4, 0], [3, 4]]);
    await js(`ayah.undo()`); assert.equal(await js('return ayah.doc.videoClips[1].timelineStart'), 6);
    await js(`ayah.select(null)`);
    await mouse(await at(1), lane, mid + 25, lane);                                       // a mouse needs no hold: the first clip behind the second
    assert.deepEqual(await js('return ayah.doc.videoClips.map(c=>+(c.sourceOut-c.sourceIn).toFixed(1))'), [3, 6]);
    await js(`ayah.undo(); ayah.select(null)`);
    await mouse(await at(1), ty + 110, await at(3), ty + 110, 400);                            // slide the sound 2 s
    assert.ok(Math.abs(await js('return ayah.doc.audioClips[0].timelineStart') - 2) < 0.2, 'sound moved');
    await js(`ayah.timeline.zoom(16)`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: mid, y: lane, deltaX: 0, deltaY: -200, modifiers: 2 }); await wait(100);
    assert.ok(await js('return ayah.timeline.pps') > 20, 'ctrl + wheel zooms');
    // captions on the preview: drag to move, corner to size
    await js(caption + `ayah.player.seekTo(1); ayah.pickClip(ayah.doc.videoClips[0]); ayah.captions.seek(1,false)`); await until(`document.querySelector('.frame')`, 'caption box'); await wait(300);
    let [fx, fy, fw, fh] = await box('.frame');
    await mouse(fx + fw / 2, fy + fh / 2, fx + fw / 2, fy + fh / 2 - 150);
    const y = await js('return ayah.doc.manualCaptions[0].placement.centerY'); assert.ok(y < 0.6, 'caption moved up: ' + y);
    await click('Yes'); assert.ok(Math.abs(await js('return ayah.doc.captionPlacement.centerY') - y) < 1e-6);
    [fx, fy, fw, fh] = await box('.frame');
    await mouse(fx + fw + 6, fy + fh + 6, fx + fw + 76, fy + fh + 40);
    assert.ok(await js('return ayah.doc.manualCaptions[0].placement.scale') > 1.08, 'caption larger');
    await shot('desktop-frame');
    // caption timeline: select, drag the end grip
    await click('Captions'); await wait(200);
    const [cx, cy, , ch] = await box('.cap-timeline .timeline'), cat = t => js(`return ${cx}+ayah.captions.timeline.x(${t})`), row = cy + ch - 30;
    await mouse(await cat(5), row, await cat(5), row); await mouse(await cat(5.8) + 8, row, await cat(5.3) + 8, row);
    assert.ok(Math.abs(await js('return ayah.doc.manualCaptions[2].end') - 5.3) < 0.1, 'caption trimmed');
    await click('Undo'); assert.equal(await js('return ayah.doc.manualCaptions[2].end'), 5.8);
    // touch: a fling glides on, two fingers zoom
    await click('Back to timeline'); await size(390, 844, true); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }); await js('ayah.player.seekTo(0)'); await wait(300);
    const [px, py, pw, ph] = await box('.main-pane .timeline'), touch = (type, ...p) => cdp('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) });
    await js(`ayah.timeline.zoom(60)`); await touch('touchStart', [px + pw - 60, py + ph - 20]);
    for (let i = 1; i <= 4; i++) await touch('touchMove', [px + pw - 60 - i * 65, py + ph - 20]); // a flick, however slowly the steps are sent
    await touch('touchEnd'); const lifted = await js('return ayah.player.time'); await wait(600);
    const glided = await js('return ayah.player.time'); console.log('finger lifted at', lifted.toFixed(2), 'glided to', glided.toFixed(2));
    assert.ok(lifted > 2 && glided > lifted + 0.2, 'glide');
    await touch('touchStart', [px + 150, py + 60], [px + 230, py + 60]); await touch('touchMove', [px + 90, py + 60], [px + 290, py + 60]); await wait(60); await touch('touchEnd');
    assert.ok(await js('return ayah.timeline.pps') > 90, 'pinch');
    assert.equal(await js('return ayah.player.playing'), false);
  },
  // A real recitation: the ayah is found by itself, again with the button, and Cancel works. Needs the app's test recordings.
  async finder({ js, begin, until, click, shot, wait }) {
    ff('-f', 'f32le', '-ar', '16000', '-ac', '1', '-i', join(tmpdir(), 'AyahTapParity/16.f32'), '-ar', '44100', '-b:a', '128k', join(temp, 'r.mp3'));
    await begin(); await js(`const f=new File([await (await fetch('/r.mp3')).blob()],'r.mp3',{type:'audio/mpeg'}); await ayah.addFiles([f]);`);
    await click('Quran captions'); await until('ayah.captions?.tap.finding', 'starts by itself'); await wait(500); await shot('finder-busy');
    const t = Date.now(); await until('!ayah.captions.tap.finding', 'finder done', 60000); await wait(200); await shot('finder-found');
    const got = () => js(`const x=ayah.captions.tap.target(); return x.book+':'+(x.book?ayah.captions.tap.ayahNow():0)`);
    console.log('found', await got(), 'in', ((Date.now() - t) / 1000).toFixed(1) + ' s');
    assert.equal(await got(), '99:1');
    assert.ok(await js(`const b=[...document.querySelectorAll('.tap-setup button')].find(b=>b.textContent==='Start').getBoundingClientRect(); return b.bottom<=innerHeight&&b.height>30`), 'Start in view');
    await js('ayah.captions.tap.choose(2,5)'); assert.equal(await got(), '2:5');
    await click('Find the ayah'); await until('ayah.captions.tap.finding', 'button'); await until('!ayah.captions.tap.finding', 'found again', 60000); assert.equal(await got(), '99:1');
    await js('ayah.captions.tap.choose(2,5)'); await click('Find the ayah'); await wait(150); await click('Cancel'); await wait(2500); assert.equal(await got(), '2:5');
  },
  // Video and text as one, texts and logos on the picture and on both timelines, the grips between the panes, steady lists.
  async together({ js, begin, add, caption, until, click, cdp, wait, size, shot }) {
    await size(1366, 768, false); await begin(); await add(['a.mp4', 'c.mp3']); await wait(300);
    const box = q => js(`const r=document.querySelector('${q}').getBoundingClientRect();return [r.x,r.y,r.width,r.height]`);
    const mouse = async (x0, y0, x1, y1) => {
      const m = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
      await m('mousePressed', x0, y0); for (let i = 1; i <= 6 && (x0 !== x1 || y0 !== y1); i++) { await m('mouseMoved', x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6); await wait(25); }
      await wait(80); await m('mouseReleased', x1, y1); await wait(120);
    };
    // the grip over the timeline
    let [x, y, w, h] = await box('.divider'); const tall = (await box('.main-pane'))[3];
    await mouse(x + w / 2, y + h / 2, x + w / 2, y + h / 2 - 60); assert.ok(Math.abs((await box('.main-pane'))[3] - tall - 60) < 3, 'timeline taller');
    // pulled all the way up on the main screens: the video shuts, the tools stay in view; a click opens it
    for (const at of ['main', 'text']) {
      await js(`ayah.section('${at}')`); await wait(150); [x, y, w, h] = await box('.divider'); await mouse(x + w / 2, y + h / 2, x + w / 2, 5); await wait(100); await shot('shut-' + at);
      assert.ok((await box('.stage'))[3] < 5, at + ': video shut'); const [, ty, , th] = await box('.tools'); assert.ok(ty + th <= 769, at + ': tools in view: ' + (ty + th));
      [x, y, w, h] = await box('.divider'); await mouse(x + w / 2, y + h / 2, x + w / 2, y + h / 2); assert.ok((await box('.stage'))[3] > 200, at + ': video back');
    }
    await js(`ayah.section('main')`); await wait(150);
    // a text: on the timeline, moved and shortened there, moved on the picture
    await js(caption + 'ayah.player.seekTo(1);'); await click('Others'); await wait(150); await js(`[...document.querySelectorAll('.adds button')].find(b=>b.textContent==='Text').click()`); await until(`document.querySelector('.frame')`, 'text on the picture'); await wait(250);
    const E = () => js('const e=ayah.doc.elements[0]; return [e.start,e.end,e.x,e.y,e.size]'), at = t => js(`const r=document.querySelector('.main-pane .timeline').getBoundingClientRect(); return [r.x+ayah.timeline.x(${t}), r.y+90+12]`);
    await js('ayah.timeline.zoom(60)'); await wait(80);
    let [ex, ey] = await at(6); await mouse(ex + 8, ey, (await at(3))[0] + 8, ey); let e = await E(); assert.ok(Math.abs(e[1] - 3) < 0.1, 'end grip: ' + e);
    const was = await js('return ayah.player.time'); await mouse((await at(1.5))[0], ey, (await at(2))[0], ey); // a mouse moves it at once, the playhead stays
    { const n = await E(); assert.ok(Math.abs(n[0] - e[0] - 0.5) < 0.1 && Math.abs(n[1] - e[1] - 0.5) < 0.1, 'moved half a second: ' + n); } assert.ok(Math.abs(await js('return ayah.player.time') - was) < 0.05, 'did not scroll'); await js('ayah.undo()'); await wait(100);
    await js(`ayah.player.seekTo(${was})`); await wait(80);
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }); // a finger's swipe over it scrolls, it stays
    { const a = (await at(1.5))[0], b = (await at(2))[0], t = (type, x) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: ey }] }); await t('touchStart', a); for (let i = 1; i <= 6; i++) await t('touchMove', a + (b - a) * i / 6); await wait(150); await t('touchEnd'); await wait(120); }
    assert.deepEqual((await E()).slice(0, 2), e.slice(0, 2), 'a swipe must not move it'); const swiped = was - await js('return ayah.player.time'); assert.ok(swiped > 0.25 && swiped < 0.6, 'scrolled: ' + swiped);
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: false }); await js(`ayah.player.seekTo(${was})`); await wait(80);
    { const m = (type, x) => cdp('Input.dispatchMouseEvent', { type, x, y: ey, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }), a = (await at(1.5))[0], b = (await at(2))[0]; await m('mousePressed', a); await wait(400); for (let i = 1; i <= 5; i++) { await m('mouseMoved', a + (b - a) * i / 5); await wait(25); } await m('mouseReleased', b); await wait(120); }
    e = await E(); assert.ok(Math.abs(e[0] - 0.5) < 0.1 && Math.abs(e[1] - 3.5) < 0.1, 'moved in time: ' + e);
    await shot('text-main');
    let [fx, fy, fw, fh] = await box('.frame'); await mouse(fx + fw / 2, fy + fh / 2, fx + fw / 2 + 40, fy + fh / 2 + 50); assert.ok((await E())[3] > e[3] + 0.05, 'moved on the picture');
    await js('ayah.undo()'); assert.ok(Math.abs((await E())[3] - e[3]) < 1e-6, 'undo');
    // the same in the captions screen
    await js(`ayah.pickClip(ayah.doc.videoClips[0]); ayah.captions.seek(1,false)`); await wait(400);
    assert.ok(await js(`return document.querySelectorAll('.frame').length>=2`), 'caption and text both held');
    await js('ayah.pickThing(ayah.doc.elements[0].id)'); await wait(300); assert.ok(await js(`return !!document.querySelector('.others .adds')`), 'Others open'); await shot('text-captions');
    [fx, fy, fw, fh] = await box('.frame.on'); const y0 = (await E())[3]; await mouse(fx + fw / 2, fy + fh / 2, fx + fw / 2, fy + fh / 2 + 60); assert.ok((await E())[3] > y0 + 0.05, 'moved from the captions screen');
    await click('Undo'); assert.ok(Math.abs((await E())[3] - y0) < 1e-6, 'undo there');
    [x, y, w, h] = await box('.splitter'); const side = (await box('.captions'))[2]; await mouse(x + w / 2, y + h / 2, x + w / 2 - 80, y + h / 2); assert.ok((await box('.captions'))[2] > side + 60, 'panel wider');
    // each pane gets very small, shuts, and opens again with a click
    const H = q => js(`return document.querySelector('${q}').offsetHeight`), grip = async (q, dx, dy) => { const [a, b, c, d] = await box(q); await mouse(a + c / 2, b + d / 2, a + c / 2 + dx, b + d / 2 + dy); }, usual = await H('.cap-timeline');
    await grip('.divider', 0, usual - 40); assert.ok(Math.abs(await H('.cap-timeline') - 40) < 4, 'tiny timeline ' + await H('.cap-timeline')); await wait(100); await shot('tiny');
    await grip('.divider', 0, 200); assert.equal(await H('.cap-timeline'), 0, 'timeline shut'); await shot('shut');
    await grip('.divider', 0, 0); assert.ok(Math.abs(await H('.cap-timeline') - usual) < 3, 'open again');
    await grip('.divider', 0, -700); assert.ok(await H('.stage') < 5, 'video shut ' + await H('.stage')); await grip('.divider', 0, 0); assert.ok(await H('.stage') > 200, 'video back');
    await grip('.splitter', 700, 0); assert.equal(await H('.captions'), 0, 'panel shut'); await grip('.splitter', 0, 0); assert.ok(await H('.captions') > 300, 'panel back');
    // a phone: the same grips, up and down; and other screens
    await size(390, 844, true); await wait(300); const strip = await H('.cap-timeline'); await shot('phone');
    await grip('.splitter', 0, -strip); assert.equal(await H('.cap-timeline'), 0, 'phone: timeline shut'); await grip('.splitter', 0, 0); await grip('.splitter', 0, 90); assert.ok(Math.abs(await H('.cap-timeline') - strip - 90) < 4, 'phone: larger');
    await grip('.divider', 0, -500); assert.equal(await H('.stage'), 0, 'phone: video shut'); await grip('.divider', 0, 0); await wait(100);
    for (const [w0, h0, m0, name] of [[844, 390, true, 'landscape'], [360, 640, true, 'small'], [820, 1180, true, 'tablet'], [1920, 1080, false, 'wide']]) { await size(w0, h0, m0); await wait(350); await shot('at-' + name); assert.ok(await js(`return [...document.querySelectorAll('.editor button')].filter(b=>b.offsetParent&&!b.closest('.chips,.tiles')).every(b=>{const r=b.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1})`), name + ': a button is cut off'); }
    await size(1366, 768, false); await wait(300);
    // lists stay where they are
    await click('Effects'); await wait(400);
    await js(`const c=document.querySelector('.chips'); c.scrollLeft=9999; window.was=c.scrollLeft; const t=c.lastElementChild; t.click();`); await wait(200);
    const chips = await js(`const c=document.querySelector('.chips'); return [window.was,c.scrollLeft]`); assert.ok(chips[0] > 50 && Math.abs(chips[0] - chips[1]) < 3, 'chips stay: ' + chips);
    await js(`document.querySelector('.chips button').click(); const t=document.querySelector('.tiles'); t.scrollTop=400; window.was=t.scrollTop;`); await wait(150);
    await js(`const v=document.querySelector('.tiles').getBoundingClientRect(); [...document.querySelectorAll('.tile')].find(b=>{const r=b.getBoundingClientRect();return r.top>v.top+5&&r.bottom<v.bottom}).click()`); await wait(300);
    const onNow = () => js(`return ayah.doc.overlays.filter(o=>o.enabled).map(o=>o.type)`), one = await onNow(); assert.equal(one.length, 1, 'a click switches it on');
    const tiles = await js(`return [window.was,document.querySelector('.tiles').scrollTop]`); assert.ok(tiles[0] > 100 && Math.abs(tiles[0] - tiles[1]) < 3, 'boxes stay: ' + tiles); await shot('effects-chosen');
    await js(`document.querySelector('.tile.on').click()`); await wait(150); assert.deepEqual(await onNow(), [], 'a second click switches it off');
    await js(`const t=[...document.querySelectorAll('.tile')]; t[0].click(); t[7].click();`); await wait(150); assert.equal((await onNow()).length, 2); assert.equal(await js(`return document.querySelectorAll('.on-now .opt').length`), 2); await js('ayah.captions.undo(); ayah.captions.undo()');
    // the playhead on a caption selects nothing, a tap does
    await click('Captions'); await js('ayah.captions.select(null,-1); ayah.captions.seek(2.5,false)'); await wait(200); assert.equal(await js(`return document.querySelectorAll('.cap-row.on,.cap-row.active').length+(ayah.captions.current()?1:0)`), 0, 'nothing selected');
    await js('ayah.captions.select(ayah.doc.manualCaptions[1].id,-1)'); assert.equal(await js(`return document.querySelectorAll('.cap-row.on').length`), 1);
    // an effect reaches the text, unless it is kept to the video; a transition takes the whole frame along
    const text = await js(`
      const M=ayah, g=M.gpu.gl, w=M.canvas.width, h=M.canvas.height, c=M.doc.manualCaptions[0]; cancelAnimationFrame(M.raf);
      const draw=(o,pose)=>{M.doc.overlays=o;M.touchLook();M.gpu.render({doc:{...M.doc,elements:[]},time:1,picture:null,pictureSize:[1,1],serial:0,back:'#000000',caption:c,local:null,pose});const p=new Uint8Array(w*h*4);g.bindFramebuffer(g.FRAMEBUFFER,null);g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p);let s=0,top=0;for(let i=0;i<p.length;i+=4){s+=p[i];top=Math.max(top,p[i])}return [s,top]};
      const bw=l=>[{type:'fxBw',enabled:true,values:{values:[{key:'brightness',value:'-100'},...(l?[{key:'layer',value:l}]:[])]}}];
      return [draw([])[1],draw(bw())[1],draw(bw('Video only'))[1],draw([],{alpha:0.5,x:0,y:0,sx:1,sy:1,angle:0})[1],draw([],{alpha:1,x:0,y:0,sx:1,sy:1,angle:0})[1]];`);
    console.log('brightest text: plain, dark on both, dark on the video only, frame half faded, frame at rest:', text.join(' '));
    assert.ok(text[0] > 240 && text[1] < 30 && text[2] > 240 && Math.abs(text[3] - text[0] / 2) < 4 && text[4] === text[0]);
  },
  // An effect as a thing on the video: its shape is moved, sized and turned on the picture, its time on the timeline.
  async mask({ js, begin, add, caption, until, click, cdp, wait, size, shot }) {
    await size(1366, 768, false); await begin(); await add(['b.mp4']); await wait(300); await js(caption + 'ayah.doc.metadata.aspectRatio=0; ayah.relayout(); ayah.player.seekTo(1);');
    const box = q => js(`const r=document.querySelector('${q}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`), M = () => js('const o=ayah.doc.overlays.find(o=>o.type==="fxBw"); return [o.mask.x,o.mask.y,o.mask.w,o.mask.h,o.mask.angle,o.start??0,o.end??-1]');
    const drag = async (x, y, dx, dy) => { const m = (type, a, b) => cdp('Input.dispatchMouseEvent', { type, x: a, y: b, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); await m('mousePressed', x, y); for (let i = 1; i <= 6; i++) { await m('mouseMoved', x + dx * i / 6, y + dy * i / 6); await wait(20); } await m('mouseReleased', x + dx, y + dy); await wait(150); };
    await click('Effects'); await wait(300); await js(`[...document.querySelectorAll('.tile')].find(t=>t.textContent==='Black and white').click()`); await wait(200); await click('Mask'); await click('Rectangle'); await wait(300);
    // green is in the picture only where the effect is not
    const blue = (x, y) => js(`ayah.draw(); const g=ayah.gpu.gl, c=ayah.canvas, p=new Uint8Array(4); g.bindFramebuffer(g.FRAMEBUFFER,null); g.readPixels(Math.round(${x}*c.width),Math.round((1-${y})*c.height),1,1,g.RGBA,g.UNSIGNED_BYTE,p); return p[2]-p[0]`);
    assert.ok(Math.abs(await blue(0.5, 0.5)) < 8, 'grey inside'); assert.ok(await blue(0.5, 0.05) > 60, 'colour outside');
    let [x, y] = await box('.frame.mask'); await drag(x, y, 0, -120); let m = await M(); assert.ok(m[1] < 0.35, 'moved: ' + m);
    [x, y] = await box('.frame.mask .e'); await drag(x, y, 60, 0); let n = await M(); assert.ok(n[2] > m[2] + 0.1 && Math.abs(n[3] - m[3]) < 1e-6, 'wider only: ' + n);
    [x, y] = await box('.frame.mask .se'); await drag(x, y, 30, 25); m = await M(); assert.ok(m[2] > n[2] && m[3] > n[3], 'larger');
    [x, y] = await box('.frame.mask .spin'); await drag(x, y, -120, -40); m = await M(); assert.ok(m[4] > 15 && m[4] < 80, 'turned: ' + m[4]); await click('Star'); await wait(250); await shot('mask-main');
    // its block on the timeline: hold and trim
    await js('ayah.timeline.zoom(80)'); await wait(80); const at = t => js(`const r=document.querySelector('.main-pane .timeline').getBoundingClientRect(); return [r.x+ayah.timeline.x(${t}), r.y+90+12]`), [ex, ey] = await at(3);
    await drag(ex + 8, ey, (await at(2))[0] - ex, 0); m = await M(); assert.ok(Math.abs(m[6] - 2) < 0.15, 'ends at 2 s: ' + m); const same = () => js(`ayah.draw(); const g=ayah.gpu.gl,c=ayah.canvas,p=new Uint8Array(c.width*c.height*4); g.bindFramebuffer(g.FRAMEBUFFER,null); g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p); let n=0; for(let i=0;i<p.length;i+=4) if(Math.abs(p[i]-p[i+2])<8&&p[i]>20&&p[i]<200) n++; return n`);
    await js('ayah.player.seekTo(1)'); await wait(300); const during = await same(); await js('ayah.player.seekTo(2.6)'); await wait(300); const after = await same(); console.log('grey pixels while it shows and after its end:', during, after); assert.ok(during > 2000 && after < during / 4);
    // the captions screen has the same block and shape; undo; one click removes it
    await js('ayah.pickClip(ayah.doc.videoClips[0]); ayah.captions.seek(1,false)'); await wait(300); await click('Effects'); await wait(400); assert.ok(await js(`return !!document.querySelector('.frame.mask')`), 'shape in the captions screen'); await shot('mask-captions');
    await js(`document.querySelector('.tile.on').click()`); await wait(200); assert.equal(await js(`return document.querySelectorAll('.frame.mask').length`), 0); await js('ayah.captions.undo()'); await wait(200); assert.equal(await js('return ayah.doc.overlays.find(o=>o.type==="fxBw").enabled'), true);
    await size(390, 844, true); await wait(400); await shot('mask-phone');
  },
  // Everything on the picture is picked, moved and sized there; its row on the timeline is its layer (mouse, then a finger).
  async layers({ js, begin, add, until, click, cdp, wait, size, shot }) {
    await size(1366, 768, false); await begin(); await add(['b.mp4']); await wait(300); await js('ayah.doc.metadata.aspectRatio=0; ayah.relayout(); ayah.player.seekTo(1);'); await wait(200);
    const m = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const drag = async (x, y, X, Y, hold = 0) => { await m('mousePressed', x, y); await wait(hold); for (let i = 1; i <= 8; i++) { await m('mouseMoved', x + (X - x) * i / 8, y + (Y - y) * i / 8); await wait(20); } await m('mouseReleased', X, Y); await wait(180); };
    const tap = async (x, y) => { await m('mousePressed', x, y); await m('mouseReleased', x, y); await wait(350); };
    const pt = (x, y) => js(`const r=ayah.canvas.getBoundingClientRect(); return [r.x+r.width*${x}, r.y+r.height*${y}]`), O = t => js(`const o=ayah.doc.overlays.find(o=>o.type==='${t}'); return {...o, mask:o.mask??null}`), on = () => js('return ayah.thing'), rows = () => js('return Object.fromEntries(ayah.things.things().map(e=>[e.id,e.row]))');
    // an effect without a shape: a click on the bare picture takes it, a box around the whole video shows, its corner makes it smaller
    await js(`ayah.doc.overlays=[{type:'fxBw',enabled:true,values:{values:[]}}]; ayah.touchLook(); ayah.touched();`); await wait(200);
    await tap(...await pt(0.3, 0.4)); assert.equal(await on(), 'fx:fxBw', 'a click on the picture'); assert.ok(await js(`return !!document.querySelector('.frame.mask.on')`)); await shot('layers-whole');
    const inside = await js(`const s=ayah.stage.getBoundingClientRect(); return [...document.querySelectorAll('.frame.on i')].filter(i=>{const r=i.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return x<s.x||x>s.right||y<s.y||y>s.bottom}).map(i=>i.className)`); assert.deepEqual(inside, [], 'grips out of reach');
    const G = q => js(`const r=document.querySelector('.frame.on .${q}').getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]`);
    let [x, y] = await G('se'), [cx, cy] = await pt(0.5, 0.5); await drag(x, y, cx, cy); let o = (await O('fxBw')).mask; assert.ok(o && Math.abs(o.x - o.w * 0.28125) < 0.02 && o.w < 1.1, 'half as large, the other corner stays: ' + JSON.stringify(o));
    await drag(...await pt(0.1, 0.1), ...await pt(0.4, 0.4)); let p = (await O('fxBw')).mask; assert.ok(Math.abs(p.x - o.x - 0.3) < 0.02 && Math.abs(p.y - o.y - 0.3) < 0.02 && p.w === o.w, 'moved from anywhere on it'); await shot('layers-smaller');
    await js('ayah.undo()'); await wait(100); assert.ok(Math.abs(((await O('fxBw')).mask?.x ?? 0.5) - p.x) > 0.1, 'undo');
    // pulled back over everything = no shape again
    await js(`ayah.changeMask('fx:fxBw',q=>{q.x=.45;q.y=.5;q.w=16/9*.9;q.h=1}); ayah.pickThing('fx:fxBw')`); await wait(150); [x, y] = await G('e'); await drag(x, y, (await pt(1, 0.5))[0] , y); assert.equal((await O('fxBw')).mask, null, 'the whole video again');
    // a text lies on it and is taken first; the effect beside it still is
    await js(`ayah.pickThing(null); ayah.section('text')`); await wait(150); await js(`[...document.querySelectorAll('.adds button')].find(b=>b.textContent==='Text').click()`); await wait(300); const id = await on(); await js('ayah.pickThing(null)');
    await tap(...await pt(0.1, 0.8)); assert.equal(await on(), 'fx:fxBw'); await tap(...await pt(0.5, 0.25)); assert.equal(await on(), id, 'the text is on top'); await tap(...await pt(0.1, 0.8)); assert.equal(await on(), 'fx:fxBw');
    // its row is its layer: held and pulled above the effect, the text is no longer grey
    await js(`ayah.doc.elements[0].color='#FF2020'; ayah.doc.elements[0].size=3; ayah.redraw(); ayah.timeline.zoom(80)`); await wait(200); const red = () => js(`ayah.draw(); const g=ayah.gpu.gl,c=ayah.canvas,p=new Uint8Array(c.width*c.height*4); g.bindFramebuffer(g.FRAMEBUFFER,null); g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p); let n=0; for(let i=0;i<p.length;i+=4) if(p[i]-p[i+1]>120) n++; return n`);
    const T = (t, row) => js(`const r=document.querySelector('.main-pane .timeline').getBoundingClientRect(), k=ayah.timeline.k; return [r.x+ayah.timeline.x(${t}), r.y+(90+28*${row}+13)*k]`), r0 = await rows(); assert.deepEqual([r0['fx:fxBw'], r0[id]], [0, 1]); assert.equal(await red(), 0, 'under the effect: grey');
    { const [a, b] = await T(1, 1), [c, d] = await T(1, -0.8); await m('mousePressed', a, b); for (let i = 1; i <= 8; i++) { await m('mouseMoved', a + (c - a) * i / 8, b + (d - b) * i / 8); await wait(20); } await wait(60); await shot('layers-ghost'); const seen = await js(`const t=ayah.timeline, c=t.canvas, k=c.width/c.getBoundingClientRect().width; return [...c.getContext('2d').getImageData(Math.round(t.x(2)*k), Math.round((90-28*.8+4)*t.k*k), 1, 1).data]`); assert.ok(seen[0] > 60 && seen[2] < 170, 'the held block lies over the video, not under it: ' + seen); await m('mouseReleased', c, d); await wait(200); }
    let r = await rows(); assert.deepEqual([r[id], r['fx:fxBw']], [0, 1], 'the text is in front'); assert.ok(await red() > 500, 'and not grey any more'); await js('ayah.undo()'); await wait(100); assert.deepEqual(await rows(), r0, 'one undo step'); assert.equal(await red(), 0); await js('ayah.redo()'); await wait(100);
    // sideways and down in one go; two that do not meet share a row
    await js(`const e=ayah.doc.elements[0]; e.start=0; e.end=1; const o=ayah.doc.overlays[0]; o.start=0; o.end=1; ayah.touched(); ayah.player.seekTo(1)`); await wait(150); r = await rows();
    await drag(...await T(0.5, r[id]), ...await T(1.7, r['fx:fxBw']), 400); r = await rows(); assert.equal(r[id], r['fx:fxBw'], 'one row'); const e = await js('const e=ayah.doc.elements[0]; return [e.start,e.end]'); assert.ok(Math.abs(e[0] - 1.2) < 0.06 && Math.abs(e[1] - 2.2) < 0.06, 'later: ' + e);
    // picked on the timeline while the playhead is elsewhere: it goes there and the box shows
    await js(`ayah.pickThing(null); ayah.player.seekTo(0.5)`); await wait(150); await tap(...await T(1.6, 0)); assert.equal(await on(), id); assert.ok(await js(`return !!document.querySelector('.frame.on')`), 'its box shows'); assert.ok(await js('return ayah.player.time') >= 1.19); await shot('layers-shared');
    // the file has the same picture
    await js(`const d=ayah.doc, e=d.elements[0], o=d.overlays[0]; e.start=o.start=0; e.end=o.end=-1; e.layer=0; o.layer=1; ayah.touched(); window.done=null; ayah.testExport(720,25).then(async r=>{const v=document.createElement('video'); v.muted=true; v.src=URL.createObjectURL(r.blob); await new Promise((y,n)=>{v.onloadeddata=y;v.onerror=n}); v.currentTime=1; await new Promise(y=>v.onseeked=y); const c=new OffscreenCanvas(v.videoWidth,v.videoHeight),g=c.getContext('2d'); g.drawImage(v,0,0); const p=g.getImageData(0,0,c.width,c.height).data; let n=0; for(let i=0;i<p.length;i+=4) if(p[i]-p[i+1]>100) n++; window.done={n}}).catch(e=>window.done={error:String(e)})`);
    await until('window.done', 'export', 60000); const file = await js('return window.done'); console.log('red pixels in the file:', JSON.stringify(file)); assert.ok(file.n > 500);
    // a finger in the captions screen: hold, up, let go
    await size(390, 844, true); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }); await js('ayah.pickClip(ayah.doc.videoClips[0])'); await wait(400); await js('ayah.captions.seek(1,false); ayah.pickThing("fx:fxBw")'); await wait(400);
    const C = row => js(`const t=ayah.captions.timeline, r=t.canvas.getBoundingClientRect(), L=t.lanes(); return [r.x+t.x(1.3), r.bottom-L.things+L.row*(${row}+.5)]`), touch = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    { const [a, b] = await C(1), [c, d] = await C(-0.8); await touch('touchStart', a, b); await wait(400); for (let i = 1; i <= 6; i++) { await touch('touchMove', a + (c - a) * i / 6, b + (d - b) * i / 6); await wait(25); } await shot('layers-phone'); await touch('touchEnd'); await wait(200); }
    r = await rows(); assert.deepEqual([r['fx:fxBw'], r[id]], [0, 1], 'the effect is in front again'); await js('ayah.captions.undo()'); await wait(150); r = await rows(); assert.deepEqual([r['fx:fxBw'], r[id]], [1, 0], 'undo there');
  },
  // Every block of the template: one click opens its settings with Delete on top, a hold moves it up, down and sideways; on both timelines.
  // (Nothing is drawn meanwhile: this is about the fingers, and the effects are slow without a graphics card.)
  async movable({ js, begin, add, caption, click, cdp, wait, size, shot }) {
    await size(1366, 768, false); await begin(); await add(['a.mp4']); await wait(300); await js(caption + 'const G=ayah.gpu.constructor.prototype; window.drawn=[G.render,G.sample]; G.render=G.sample=()=>{}; ayah.testTemplate(); ayah.touchLook(); ayah.touched(); ayah.timeline.zoom(60); ayah.player.seekTo(3); window.start0=JSON.stringify([ayah.doc.overlays,ayah.doc.elements]);'); await wait(300);
    const m = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const L = () => js('return ayah.things.things().map(e=>[e.id,e.name,e.row,e.start,e.end])'), one = async id => (await L()).find(e => e[0] === id), back = () => js('const [o,e]=JSON.parse(window.start0); ayah.doc.overlays=o; ayah.doc.elements=e; ayah.touchLook(); ayah.touched(); ayah.player.seekTo(3); ayah.timeline.scrollY=0;');
    const at = (row, dx = 0) => js(`const t=ayah.timeline, max=t.deep, r=t.canvas.getBoundingClientRect(); t.scrollY=Math.min(max,Math.max(0,28*t.k*(${row}-1))); t.dirty=true; return [r.x+r.width/2+${dx}, r.y+t.top0-t.scrollY+28*t.k*(${row}+.45)]`);
    const hold = async (a, b, x, y) => { await m('mousePressed', a, b); await wait(380); for (let i = 1; i <= 6; i++) { await m('mouseMoved', a + (x - a) * i / 6, b + (y - b) * i / 6); await wait(15); } await m('mouseReleased', x, y); await wait(80); };
    const all = await L(); console.log(all.map(e => e[1] + ' in row ' + e[2]).join(', ')); assert.ok(all.length >= 7);
    for (const [id, name, row] of all) {
      const [x, y] = await at(row); await m('mousePressed', x, y); await m('mouseReleased', x, y); await wait(250);
      assert.equal(await js('return ayah.thing'), id, name + ': one click selects it'); const del = await js(`const b=[...document.querySelectorAll('.section [title^="Delete "]')].find(b=>b.offsetParent); if(!b) return null; const r=b.getBoundingClientRect(), q=b.closest('.part-head').querySelector('h3').textContent; return [q,r.y]`); assert.ok(del && del[0] === name, name + ': its settings with Delete: ' + del);
      { const [a, b] = await at(row, 5); await hold(a, b, a + 90, b + 3); } let e = await one(id); assert.ok(Math.abs(e[3] - 1.5) < 0.1 && e[4] === -1 && e[2] === row, name + ' later: ' + e);
      { const [a, b] = await at(row, 60); await hold(a, b, a - 90, b); } e = await one(id); assert.ok(e[3] < 0.05 && e[4] === -1, name + ' whole again: ' + e);
      { const [a, b] = await at(row); await hold(a, b, a - 60, b); } e = await one(id); assert.ok(e[3] === 0 && Math.abs(e[4] - 5) < 0.1, name + ' ends sooner: ' + e); await back();
      { const to = row ? row - 1 : 1, [a, b] = await at(row), k = await js('return 28*ayah.timeline.k'); await hold(a, b, a + 6, b + (to - row) * k); e = await one(id); assert.notEqual(row ? e[2] : e[2] - 1, row ? row : 0 - 1, name); assert.ok(JSON.stringify((await L()).map(q => q[2])) !== JSON.stringify(all.map(q => q[2])) && e[3] === 0 && e[4] === -1, name + ' other layer, same time: ' + e); await back(); }
    }
    await js('[ayah.gpu.constructor.prototype.render]=window.drawn; ayah.redraw()'); await at(all.find(e => e[1] === 'Flower')[2]); await js(`ayah.pickThing(ayah.doc.elements.find(e=>e.kind==='logo').id)`); await wait(300); await shot('movable-flower');
    const n = await js('return ayah.doc.elements.length'); await click('Delete Flower'); assert.equal(await js('return ayah.doc.elements.length'), n - 1); await js('ayah.undo()'); assert.equal(await js('return ayah.doc.elements.length'), n);
    await js(`ayah.pickThing('fx:nvSnowFlake')`); await wait(300); await shot('movable-snow'); await js(`document.querySelector('.part-head [title^="Delete "]').click()`); assert.equal(await js(`return ayah.doc.overlays.find(o=>o.type==='nvSnowFlake').enabled`), false); await js('ayah.undo()');
  },
  // The same with a finger in the captions screen of a phone.
  async movable_finger({ js, begin, add, caption, click, cdp, wait, size, shot }) {
    await size(390, 844, true); await begin(); await add(['a.mp4']); await wait(300); await js(caption + 'const G=ayah.gpu.constructor.prototype; window.drawn=[G.render,G.sample]; G.render=G.sample=()=>{}; ayah.testTemplate(); ayah.touchLook(); ayah.touched();');
    const L = () => js('return ayah.things.things().map(e=>[e.id,e.name,e.row,e.start,e.end])'), one = async id => (await L()).find(e => e[0] === id), all = await L();
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }); await js('ayah.pickClip(ayah.doc.videoClips[0])'); await wait(400); await js('ayah.captions.seek(3,false); ayah.captions.timeline.zoom(60)'); await click('Effects'); await wait(400);
    const C = (row, dx) => js(`const t=ayah.captions.timeline, r=t.canvas.getBoundingClientRect(), L=t.lanes(); return [r.x+r.width/2+${dx}, r.bottom-L.things+L.row*(${row}+.5), L.row]`), touch = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    for (const [id, name] of all) { const was = await one(id), [a, b, h] = await C(was[2], 10), up = was[2] ? -1 : 1; await touch('touchStart', a, b); await wait(380); for (let i = 1; i <= 5; i++) { await touch('touchMove', a + 12 * i, b + up * h * i / 5); await wait(15); } await touch('touchEnd'); await wait(100); const e = await one(id); assert.ok(Math.abs(e[3] - 1) < 0.1 && e[4] === -1, name + ' by finger, later: ' + e); await js('ayah.captions.undo()'); await wait(60); assert.deepEqual(await one(id), was, name + ' undone'); }
    await js('[ayah.gpu.constructor.prototype.render]=window.drawn; ayah.redraw()'); await js(`ayah.pickThing(ayah.doc.elements.find(e=>e.kind==='logo').id)`); await wait(400); await shot('movable-phone');
  },
  // The listening file does not arrive at first: it is asked for again; never there: the message says what is wrong.
  async unreached({ js, begin, cdp, wait, until, click }) {
    await begin(); await js(`const f=new File([await (await fetch('/c.mp3')).blob()],'c.mp3',{type:'audio/mpeg'}); await ayah.addFiles([f]);`); const file = join(temp, 'site', 'finder.js'), gone = yes => yes ? renameSync(file, file + '.away') : renameSync(file + '.away', file); // taken from the server: Chrome's own blocking does not reach a worker's file
    gone(true); await js(`window.asked=0; window.Worker=class extends Worker{constructor(...a){super(...a); window.asked++}}`);
    await click('Quran captions'); await until('ayah.captions?.tap.finding', 'starts by itself'); await until('window.asked===2', 'asked again'); gone(false);
    await until('!ayah.captions.tap.finding', 'heard after all', 60000); await wait(100); const said = await js(`return [...document.querySelectorAll('[class*=toast]')].map(e=>e.textContent).join()`); console.log('said:', said); assert.ok(/^Found|not recognised/.test(said), 'it did listen (to a tone): ' + said); assert.ok(await js('return window.asked') >= 3, 'the first two did not arrive');
    await cdp('Page.reload'); await until(`document.querySelector('.project-open')`, 'home'); await js(`document.querySelector('.project-open').click()`); await until('window.ayah', 'open'); gone(true); await click('Quran captions'); await until('ayah.captions', 'captions'); await until('!ayah.captions.tap.finding', 'gave up', 20000);
    await js(`ayah.captions.ai()`); await until(`/cannot be reached/.test(document.body.textContent)`, 'the reason', 20000);
  },
  // The same effect many times, and templates that keep what was changed in them.
  async copies({ js, begin, add, caption, until, click, wait, size, shot }) {
    await size(1366, 768, false); await begin(); await add(['a.mp4']); await wait(300); await js(caption + 'ayah.player.seekTo(1); ayah.pickClip(ayah.doc.videoClips[0]);'); await until('ayah.captions', 'captions screen'); await js('ayah.captions.seek(1,false)'); await click('Effects'); await wait(400);
    const tile = t => js(`[...document.querySelectorAll('.tile')].find(b=>b.textContent.trim()===${JSON.stringify(t)}).click()`), on = () => js(`return ayah.doc.overlays.filter(o=>o.enabled).map(o=>o.type+(o.copy?'~':''))`), head = () => js(`return document.querySelector('.part-head h3')?.textContent`);
    await tile('Glow'); await wait(150); await click('Add another'); await wait(150); await click('Add another'); await wait(200);
    assert.deepEqual(await on(), ['nvGlow', 'nvGlow~', 'nvGlow~']); assert.equal(await head(), 'Glow 3'); assert.equal(await js(`return document.querySelector('.tile.chosen').dataset.n`), '3'); assert.equal(await js(`return new Set(ayah.things.things().map(e=>e.row)).size`), 3, 'a layer each');
    // each its own: settings, place, time, layer
    await js(`const [,b,c]=ayah.doc.overlays; b.values.values=[{key:'color',value:'#FF2020'}]; b.mask={shape:'ellipse',x:.25,y:.5,w:.5,h:.8,angle:0,feather:.2,round:0,sides:5,opacity:1,invert:false}; ayah.touchLook(); ayah.touched(); ayah.things.moveThing('fx:nvGlow~'+c.copy,2,4,-1,false);`); await wait(200);
    assert.deepEqual(await js(`return ayah.doc.overlays.map(o=>[o.start??0,o.end??-1,!!o.mask,o.values.values.length])`), [[0, -1, false, 0], [0, -1, true, 1], [2, 4, false, 0]]);
    await tile('Gold text'); await wait(100); await click('Add another'); await wait(200); assert.ok((await js(`return ayah.things.things().map(e=>e.name)`)).includes('Gold text 2'), 'text effects are blocks too'); await shot('copies-effects');
    await tile('Gold text'); await wait(150); assert.equal((await on()).filter(t => t.startsWith('textGold')).length, 1, 'a click on the box takes one away'); await js('ayah.captions.undo()'); await wait(150); assert.equal((await on()).filter(t => t.startsWith('textGold')).length, 2);
    // drawn: the fast way and the exported one as the long way, each copy adds something
    const r = await js(`const M=ayah, G=M.gpu.constructor, w=640, h=360, pic=M.rawPicture(), one=()=>new G(new OffscreenCanvas(w,h),M.lib.still), S=one(), E=one(), P=one(); S.slowWay=true; E.fixed=true;
      const e=(type,copy,v={},mask)=>({type,enabled:true,...(copy?{copy}:{}),values:{values:Object.entries(v).map(([key,value])=>({key,value:String(value)}))},...(mask?{mask}:{})}), m=(x,y)=>({shape:'ellipse',x,y,w:.7,h:.7,angle:0,feather:.3,round:0,sides:5,opacity:1,invert:false});
      const read=(x,overlays)=>{x.render({doc:{...M.doc,elements:[],overlays},time:1.3,...pic,caption:M.doc.manualCaptions[0],local:null}); const g=x.gl,p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); return p}, off=(a,b)=>{let n=0; for(let i=0;i<a.length;i++) if(Math.abs(a[i]-b[i])>8) n++; return 100*n/a.length}, out=[];
      for(const [name,l] of Object.entries({glows:[e('nvGlow'),e('nvGlow','a',{color:'#FF4040'}),e('nvGlow','b',{color:'#40FF40',intensity:.6})], places:[e('nvGlow',0,{},m(.3,.5)),e('nvGlow','a',{color:'#FF4040'},m(.7,.6))], heat:[e('nvHeatWave',0,{amplitude:.05}),e('nvHeatWave','a',{amplitude:.2,scale:2,direction:90})], mixed:[e('nvHeatWave',0,{amplitude:.05}),e('nvGlow'),e('nvGlow','a',{color:'#4040FF'})], blurs:[e('nvRGBBlur'),e('nvGlow'),e('nvRGBBlur','a')], golds:[e('textGold'),e('textGold','a',{light:'#A0C0FF',dark:'#2040C0'})]})){
        M.touchLook(); const a=read(S,l), b=read(E,l), c=read(P,l), d=read(P,l.slice(0,-1)); out.push([name,off(a,b),off(a,c),off(c,d),[S,E,P].map(x=>x.gl.getError()).join('')]); await new Promise(r=>setTimeout(r)); } return out;`);
    for (const [name, file, preview, adds, bad] of r) { console.log(name, 'export', file.toFixed(3) + '%', 'preview', preview.toFixed(3) + '%', 'the last one changes', adds.toFixed(2) + '%'); assert.ok(file < 0.6 && preview < 0.6, name + ': another picture'); assert.ok(adds > 0.02, name + ': the last one is not drawn'); assert.equal(bad, '000'); }
    // templates
    const go = () => click('Templates and presets').then(() => wait(250)), chip = async t => { await go(); await js(`[...document.querySelectorAll('.template-parts .pills .btn')].find(b=>b.textContent===${JSON.stringify(t)}).click()`); await wait(300); }, glow = () => js(`return ayah.doc.overlays.find(o=>o.type==='nvGlow'&&!o.copy).values.values.find(v=>v.key==='intensity')?.value`), is = id => until(`ayah.doc.templateId==='${id}'`, id);
    await click('Templates and presets'); await wait(200); await click('Light on black'); await is('light'); await wait(400);
    const parts = await js(`return [...document.querySelectorAll('.template-parts .pills .btn')].map(b=>b.textContent)`); console.log(parts.join(', ')); for (const p of ['Arabic', 'Translation', 'Person', 'Glow', 'Heat Wave', 'Rising dust', 'Fill Color', 'Transition']) assert.ok(parts.includes(p), p);
    for (const p of parts) { // each opens in its own section, at the top, and nothing is set in the Templates tab itself
      await chip(p); const tab = p === 'Transition' ? 'transition' : /Glow|Wave|dust|Fill/.test(p) ? 'effects' : 'style'; assert.equal(await js(`return ayah.captions.root.dataset.tab`), tab, p);
      if (!['Arabic', 'Translation', 'Transition'].includes(p)) assert.equal(await head(), p);
    }
    await go(); assert.equal(await js(`return document.querySelectorAll('.captions .cap-content .row, .captions .cap-content .tile').length`), 0, 'no settings with the templates'); await shot('template-parts');
    await chip('Glow'); await js(`ayah.doc.overlays.find(o=>o.type==='nvGlow').values.values.find(v=>v.key==='intensity').value='2.5'; ayah.touchLook(); ayah.touched();`); await click('Add another'); await wait(400); await shot('copies-template'); await go();
    await click('Light on black'); await wait(300); assert.equal(await glow(), '2.5', 'a click changes nothing'); await click('Light on black'); await wait(200);
    await click('Purple flower'); await is('flower'); await wait(300); assert.equal(await glow(), '0.3'); await click('Light on black'); await is('light'); await wait(300); assert.equal(await glow(), '2.5', 'as it was left'); assert.equal((await on()).filter(t => t.startsWith('nvGlow')).length, 2);
    await js(`ayah.pickThing('fx:fxDust')`); await wait(300); assert.equal(await js(`return ayah.captions.root.dataset.tab`), 'effects', 'its block opens its settings where they live'); assert.equal(await head(), 'Rising dust'); await go();
    await click('Return to original'); await wait(400); assert.equal(await glow(), '0.3'); assert.equal((await on()).filter(t => t.startsWith('nvGlow')).length, 1); await js('ayah.captions.undo()'); await wait(300); assert.equal(await glow(), '2.5', 'undo brings the changes back');
    await size(390, 844, true); await wait(400); await go(); await shot('copies-phone'); assert.equal(await js(`return [...document.querySelectorAll('.template-parts .btn')].filter(e=>{const r=e.getBoundingClientRect();return e.offsetParent&&r.width&&(r.right>innerWidth+1||r.left<-1)}).length`), 0, 'cut off on a phone');
  },
  // Two light sweeps and two glitches of the text: what is in the exported file is what the preview shows at the same time, and each of the two does something.
  async copies_export({ js, begin, add, until, wait, caption }) {
    await begin(); await add(['b.mp4']); // (one colour: whatever differs is the text)
    await js(caption + `const e=(type,copy,v)=>({type,enabled:true,...(copy?{copy}:{}),values:{values:Object.entries(v).map(([key,value])=>({key,value:String(value)}))}}); d.manualCaptions=[{...d.manualCaptions[0],start:0,end:3}];
      d.overlays=[e('textSweep','',{every:2,color:'#FF3030',strength:100,width:60}),e('textSweep','two',{every:3,color:'#30FF30',strength:100,width:60}),e('textGlitch','',{strength:100,often:100,split:100}),e('textGlitch','two',{strength:80,often:100,split:60})]; ayah.pickThing(null); ayah.touchLook(); ayah.touched(); ayah.player.edited(); window.done=null;
      ayah.testExport(720,25).then(async r=>{const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));window.done={data:btoa(s)}},e=>{window.done={error:e.stack||e.message}})`);
    await until('window.done', 'export', 60000); const r = await js('return window.done'); assert.ok(!r.error, r.error); const file = join(out, 'copies-export.mp4'); writeFileSync(file, Buffer.from(r.data, 'base64'));
    // Everything at the file's own size; the square of 16 x 16 points that is furthest apart (colours of a file are coarser than a point).
    const w = 720, h = 1280, line = [], cells = p => { const o = new Float64Array((w / 16) * (h / 16) * 3); for (let i = 0; i < p.length; i++) if (i % 4 < 3) { const x = (i >> 2) % w, y = Math.floor((i >> 2) / w); o[((y >> 4) * (w / 16) + (x >> 4)) * 3 + (i % 4)] += p[i] / 256; } return o; }, apart = (a, b) => { const x = cells(a), y = cells(b); return +x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0).toFixed(1); };
    await js(`const G=ayah.gpu.constructor; window.draw=[false,true].map(fixed=>{const g=new G(new OffscreenCanvas(${w},${h}),ayah.lib.still); g.fixed=fixed; return g})`);
    const drawn = async (k, fixed, without = -1) => Buffer.from(await js(`const M=ayah,A=draw[${+fixed}],w=${w},h=${h}; M.touchLook(); A.render({doc:{...M.doc,overlays:M.doc.overlays.filter((o,i)=>i!==${without})},time:${k / 25},...M.rawPicture(),caption:M.doc.manualCaptions[0],local:null}); const p=new Uint8Array(w*h*4); A.gl.readPixels(0,0,w,h,A.gl.RGBA,A.gl.UNSIGNED_BYTE,p); const q=new Uint8Array(p.length); for(let y=0;y<h;y++) q.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4); let s=''; for(let i=0;i<q.length;i+=8192) s+=String.fromCharCode(...q.subarray(i,i+8192)); return btoa(s)`), 'base64');
    const filed = k => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${k}),scale=${w}:${h}:in_color_matrix=bt709,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1e7 });
    for (const k of [5, 12, 18, 60]) { // still, both sweeps and glitches, sweeps, a glitch
      const [p, e, f] = [await drawn(k, false), await drawn(k, true), filed(k)];
      line.push({ second: k / 25, 'preview / export': apart(p, e), 'file / preview': apart(p, f), 'without sweep 2': apart(p, await drawn(k, false, 1)), 'without glitch 2': apart(p, await drawn(k, false, 3)) });
    }
    console.table(line);
    for (const what of ['without sweep 2', 'without glitch 2']) assert.ok(line.some(x => x[what] > 40), what + ': it is drawn');
    for (const x of line) { assert.ok(x['preview / export'] <= 1, `the export draws something else at ${x.second} s`); assert.ok(x['file / preview'] < 20, `the file differs from the preview at ${x.second} s: ${x['file / preview']}`); }
  },
  // Undo, redo and moving in time never lose or double anything: each line was a bug once (found 2026-12-26).
  async steady({ js, begin, add, caption, until, click, cdp, wait, size }) {
    const bad = [], ok = (what, yes, more = '') => { console.log((yes ? 'ok   ' : 'WRONG ') + what, more); if (!yes) bad.push(what); };
    const key = (k, more = '') => js(`document.activeElement?.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,cancelable:true${more}}))`), undo = () => key('z', ',ctrlKey:true'), redo = () => key('y', ',ctrlKey:true');
    const slide = (name, v) => js(`const s=[...document.querySelectorAll('.slider')].find(x=>x.ariaLabel==='${name}'&&x.offsetParent); s.value=${v}; s.dispatchEvent(new Event('input',{bubbles:true}));`);
    await size(1366, 768, false); await begin();
    // a file that cannot be read does not keep the others out
    await js(`const get=async n=>new File([await (await fetch('/'+n)).blob()],n,{type:n.endsWith('mp3')?'audio/mpeg':'video/mp4'}); await ayah.addFiles([await get('a.mp4'), new File(['no video'],'bad.mp4',{type:'video/mp4'}), new File([],'empty.png',{type:'image/png'}), await get('c.mp3')]);`);
    ok('the files after a bad one are added too', (await js(`return ayah.doc.media.map(m=>m.fileName).join()`)) === 'a.mp4,c.mp3', await js(`return ayah.doc.media.map(m=>m.fileName).join()`));
    const told = await js(`return [...document.querySelectorAll('dialog')].map(d=>d.textContent).join(' | ')`); ok('each bad file is named, in one message', /bad\.mp4/.test(told) && /empty\.png/.test(told) && (await js(`return document.querySelectorAll('dialog').length`)) === 1, told); await js(`document.querySelectorAll('dialog button.primary').forEach(b=>b.click())`);
    await js(caption + 'ayah.touched(); ayah.player.seekTo(1);');
    const own = `{id:'own',kind:'text',text:'Your text',arabic:'',surah:0,showArabic:true,showLatin:true,mediaAssetId:'',start:0,end:-1,x:.5,y:.25,size:1,opacity:1,color:'#FFFFFF',font:'Default',bold:false,shadow:true}`;
    const e = () => js(`const e=ayah.doc.elements[0]; return e&&[Math.round(e.size*100),Math.round(e.opacity*100)]`), caps = async () => { await js(`if(ayah.captions) ayah.closeCaptions(); ayah.pickClip(ayah.doc.videoClips[0])`); await until('ayah.captions', 'captions'); await wait(200); };
    const word = async () => { await until(`document.querySelector('.tap-words .word.now')`, 'the next word', 3000); await js(`const b=document.querySelector('.tap-words .word.now'); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); b.click()`); }, taps = () => js(`return ayah.doc.tapTakes.at(-1).taps.length`);
    const plays = async () => { await js(`if(ayah.player.playing) ayah.player.pause(); ayah.captions.toggle()`); await wait(200); const p = await js('return ayah.player.playing'); await js('ayah.player.pause()'); return p; };
    const part1 = async f => { try { await f(); } catch (e) { ok('stopped: ' + String(e.message).split('\n')[0], false); } await js(`document.querySelectorAll('dialog button.primary').forEach(b=>b.click()); if(window.ayah&&!ayah.doc.elements.length){ ayah.doc.elements.push(${own}); ayah.touched(); }`); };
    // the main editor: a slider, undo at once, the same slider again
    await part1(async () => {
      await click('Others'); await wait(150); await js(`[...document.querySelectorAll('.adds button')].find(b=>b.textContent==='Text').click()`); await wait(1600);
      await slide('Size', 150); await undo(); await slide('Size', 200); await undo(); ok('main: a change right after undo is a step of its own', (await e())?.[0] === 100, await e());
      await slide('Size', 170); await slide('Opacity', 50); await slide('Size', 180); await undo(); ok('main: settings changed in turn are steps of their own', (await e())?.join() === '170,50', await e());
      while (await js(`return ayah.doc.elements.length`)) await undo();
      await key('Delete'); await redo(); ok('main: Delete with nothing there keeps redo', (await js(`return ayah.doc.elements.length`)) === 1);
      await js(`if(!ayah.doc.elements.length) ayah.doc.elements.push({id:'x',kind:'text',text:'Your text',arabic:'',surah:0,showArabic:true,showLatin:true,mediaAssetId:'',start:0,end:-1,x:.5,y:.25,size:1,opacity:1,color:'#FFFFFF',font:'Default',bold:false,shadow:true}); ayah.touched(); ayah.section('main')`);
    });
    // the captions page
    await part1(async () => {
      await caps(); await js(`ayah.captions.showWords(false); ayah.pickThing(ayah.doc.elements[0].id)`); await wait(300);
      await js(`ayah.doc.elements[0].size=1`); await slide('Size', 150); await wait(50); await js(`ayah.captions.undo()`); await wait(400); await slide('Size', 220); ok('captions: a text can still be set after undo', (await e())[0] === 220, await e());
      await js(`ayah.captions.undo()`); await wait(50); ok('captions: a change right after undo is a step of its own', (await e())[0] === 100, await e());
      await js(`ayah.thingHost.select(null)`); await click('Text'); await click('Arabic'); await wait(100); const style = () => js(`return ayah.doc.captionLook.arabic.values.find(v=>v.key==='size')?.value??'100'`);
      await wait(250); await slide('Size', 130); await undo(); await wait(300); await slide('Size', 160); await undo(); ok('captions: the same for the text settings', (await style()) === '100', await style());
    });
    // Play works after the playhead was moved, however the move ended
    await part1(async () => {
      await js(`ayah.captions.seek(1,false); const b=ayah.captions.bar; b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); b.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));`); ok('Play works after a press on the bar that did not move it', await plays()); await js('ayah.player.endScrub()');
      const [x, y] = await js(`const r=document.querySelector('.cap-timeline canvas').getBoundingClientRect(); return [r.x+r.width/2,r.y+8]`), touch = (type, tx) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: tx, y }] });
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }); await touch('touchStart', x); for (let i = 1; i <= 6; i++) await touch('touchMove', x - i * 14); await js(`ayah.captions.timeline.fling.velocity=600`); await touch('touchEnd'); await js(`ayah.player.beginScrub(); ayah.captions.timeline.fling.velocity=600`); ok('Play works while the timeline still glides', await plays()); await js('ayah.player.endScrub()'); await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
    });
    // the background of a sound and tapped words belong to the visit: undo on the timeline takes them back, nothing else does
    await part1(async () => {
      await js(`ayah.closeCaptions(); ayah.touched()`); await js(`ayah.pickClip(ayah.doc.audioClips[0])`); await until('ayah.captions', 'captions of the sound'); await wait(200); const past = await js('return ayah.past.length');
      await click('Background behind the captions'); await js(`[...document.querySelectorAll('dialog .opt')].find(b=>b.textContent==='1:1').click()`); await click('Done'); await js('ayah.closeCaptions()'); ok('the canvas set at the background can be undone', (await js('return ayah.past.length')) === past + 1 && (await js('return ayah.doc.metadata.aspectRatio')) === 1); await undo(); ok('undo brings the shape back', (await js('return ayah.doc.metadata.aspectRatio')) === 0);
      await js(`ayah.pickClip(ayah.doc.audioClips[0])`); await until('ayah.captions.tap', 'words'); await js(`ayah.captions.showWords(true); const p=ayah.captions.tap; p.stopFinding(); p.choose(1,1); p.showSetup(false); ayah.captions.seek(1,false);`); await wait(150);
      await word(); await js('ayah.captions.seek(2,false)'); await wait(100); await word(); ok('two words tapped', (await taps()) === 2); await undo(); ok('Ctrl Z takes the last tapped word back', (await taps()) === 1, await taps()); await redo(); ok('Ctrl Y brings it again', (await taps()) === 2, await taps());
      await js('ayah.closeCaptions()'); await undo(); await redo(); ok('undo and redo on the timeline keep the tapped words', (await taps()) === 2, await taps());
    });
    // a click that moves nothing keeps redo
    await part1(async () => {
      await caps(); await js(`ayah.captions.showWords(false); const s=ayah.captions.session; s.mark(); ayah.doc.elements[0].x=.3; s.undo(); const q=ayah.things.things().find(t=>t.id===ayah.doc.elements[0].id); ayah.moveThing(q.id,q.start,q.end,q.row,false);`); ok('something put back where it was keeps redo', await js('return ayah.captions.session.canRedo'));
      await js('ayah.closeCaptions()');
    });
    // files dropped while captioning
    await part1(async () => {
      const clips = await js('return ayah.doc.audioClips.length'); await caps(); await js(`await ayah.addFiles([new File([await (await fetch('/c.mp3')).blob()],'c.mp3',{type:'audio/mpeg'})])`); ok('a file dropped on the captions page changes nothing unseen', (await js('return ayah.doc.audioClips.length')) === clips); await js('ayah.closeCaptions()');
    });
    // two clicks open one editor; leaving during an import never writes an old project over a newer one
    await part1(async () => {
      await js('ayah.save()'); await click('Back to projects'); await until(`document.querySelector('.project-open')`, 'projects'); await js(`window.frames0=0; const raf=requestAnimationFrame; window.requestAnimationFrame=f=>{window.frames0++; return raf(f)}; const b=document.querySelector('.project-open'); b.click(); b.click();`); await until('window.ayah', 'opened'); await wait(1200);
      const loops = await js(`const n=()=>new Promise(r=>setTimeout(r,0)); window.frames0=0; const t=performance.now(); let own=0; await new Promise(r=>{const f=()=>{own++; performance.now()-t<600?requestAnimationFrame(f):r()}; requestAnimationFrame(f)}); return window.frames0/own`); ok('a double click opens one editor', loops < 2.5, loops);
      await js(`window.old=ayah; window.late=ayah.addFiles([new File([await (await fetch('/b.mp4')).blob()],'b.mp4',{type:'video/mp4'})]); 0`); await click('Back to projects'); await until(`document.querySelector('.project-open')`, 'projects again'); await js(`document.querySelector('.project-open').click()`); await until('window.ayah&&window.ayah!==window.old', 'opened again'); await js(`ayah.doc.metadata.name='newer'; ayah.touched(); await ayah.save(); await window.late; await new Promise(r=>setTimeout(r,1200)); 0`);
      ok('an import that ends after leaving writes nothing', (await js(`return new Promise(r=>{const q=indexedDB.open('ayah-studio'); q.onsuccess=()=>{const g=q.result.transaction('projects').objectStore('projects').get(ayah.doc.metadata.id); g.onsuccess=()=>{q.result.close(); r(g.result.doc.metadata.name)}}})`)) === 'newer');
    });
    // one tab at a time; and it is free again after leaving
    await part1(async () => {
      const id = await js('return ayah.doc.metadata.id'), held = () => js(`return (await navigator.locks.query()).held.filter(l=>l.name==='ayah-project/${id}').length`); ok('an open project is held', (await held()) === 1);
      await click('Back to projects'); await until(`document.querySelector('.project-open')`, 'projects'); await wait(100); ok('and let go when it is left', (await held()) === 0);
      await js(`await new Promise(r=>{ const f=document.createElement('iframe'); f.id='other'; f.src='brand/mark.svg'; f.onload=()=>{ f.contentWindow.navigator.locks.request('ayah-project/${id}',()=>new Promise(()=>{})); setTimeout(r,200) }; document.body.append(f) }); document.querySelector('.project-open').click()`); await until(`document.querySelector('dialog')`, 'an answer'); ok('a project open in another tab is not opened twice', /another tab/.test(await js(`return document.querySelector('dialog').textContent`)) && !(await js('return !!window.ayah')));
      await js(`document.querySelector('dialog button.primary').click(); document.getElementById('other').remove()`); await wait(200); await js(`document.querySelector('.project-open').click()`); await until('window.ayah', 'opens once the other tab is closed');
    });
    // deleting a project leaves nothing of it
    await part1(async () => {
      await click('Back to projects'); await until(`document.querySelector('.project-open')`, 'projects'); await js(`document.querySelector('.project [title^="Delete"]').click()`); await click('Delete project'); await wait(500); ok('a deleted project leaves nothing behind', (await js(`return new Promise(r=>{const q=indexedDB.open('ayah-studio'); q.onsuccess=()=>{const t=q.result.transaction(['projects','media','peaks']), n={}; for(const s of ['projects','media','peaks']){const c=t.objectStore(s).count(); c.onsuccess=()=>{n[s]=c.result}} t.oncomplete=()=>{q.result.close(); r(Object.values(n).join())}}})`)) === '0,0,0');
    });
    assert.deepEqual(bad, []);
  },
  // Presses, slides, drags and types at random (the same for the same SEED; PHONE=1 = a phone, TAP=1 = begins with the words, EXPORT=1 = exports what came out). The project stays sound, undo and redo give back exactly what was there.
  async monkey({ js, begin, add, caption, until, wait, size, cdp }) {
    const phone = !!process.env.PHONE, steps = Number(process.env.STEPS ?? 120);
    await size(...(phone ? [390, 844, true] : [1366, 768, false])); await begin(); await add(['a.mp4', 'b.mp4', 'c.mp3']); await js(caption + 'ayah.touched();');
    await js(`let a=${seed * 7919 + 1}; const rnd=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}, one=l=>l[Math.floor(rnd()*l.length)];
      const seen=e=>{const r=e.getBoundingClientRect(); return e.offsetParent&&r.width>0&&!e.disabled}, never=/^(Back to projects|Export|Find the ayah|AI captions|Add media|Picture|Change image|Choose the picture|Remove background|Image|Video|Delete preset|Shortcuts|Change|Choose)$/;
      window.log=[]; window.text=()=>{const d=ayah.doc; return JSON.stringify({...d,metadata:d.metadata.aspectRatio})};
      window.sound=()=>{ const d=ayah.doc, bad=[], num=(o,p)=>{ if(typeof o==='number'&&!Number.isFinite(o)) bad.push('not a number: '+p); else if(o&&typeof o==='object') for(const k in o) num(o[k],p+'.'+k) }; num(d,'doc');
        for(const c of [...d.videoClips,...d.audioClips]) if(c.sourceOut-c.sourceIn<0.05||c.timelineStart<0||c.sourceIn<-1e-6) bad.push('clip '+JSON.stringify(c));
        for(const a of d.audioClips) for(const b of d.audioClips) if(a.id<b.id&&a.layerIndex===b.layerIndex&&a.timelineStart<b.timelineStart+b.sourceOut-b.sourceIn-1e-3&&b.timelineStart<a.timelineStart+a.sourceOut-a.sourceIn-1e-3) bad.push('sounds overlap');
        let at=0; for(const c of d.videoClips){ if(Math.abs(c.timelineStart-at)>1e-3) bad.push('hole between videos'); at+=c.sourceOut-c.sourceIn }
        const ids=[...d.videoClips,...d.audioClips,...d.manualCaptions,...d.elements].map(x=>x.id); if(new Set(ids).size!==ids.length) bad.push('the same id twice');
        for(const c of d.manualCaptions) if(!(c.end>c.start)) bad.push('caption '+c.start+'-'+c.end);
        const by={}; for(const c of d.manualCaptions) (by[c.mediaId]??=[]).push(c); for(const l of Object.values(by)){ l.sort((x,y)=>x.start-y.start); for(let i=1;i<l.length;i++) if(l[i].start<l[i-1].end-1e-3) bad.push('captions overlap '+l[i-1].end+' '+l[i].start) }
        if(ayah.player.time<0||ayah.player.time>ayah.player.end+1e-6) bad.push('playhead '+ayah.player.time); return [...new Set(bad)] };
      const bump=(t,x,y,kind)=>t.dispatchEvent(new PointerEvent(kind,{bubbles:true,cancelable:true,pointerId:1,pointerType:rnd()<.5?'mouse':'touch',button:0,buttons:kind==='pointerup'?0:1,clientX:x,clientY:y}));
      Element.prototype.setPointerCapture=()=>{};
      window.step=async()=>{ const box=document.querySelector('dialog:last-of-type')??document, r=rnd(), key=(k,o={})=>{log.push('key '+k+(o.shiftKey?' shift':'')); (document.activeElement??document.body).dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true,...o}))};
        if(r<.5){ const b=one([...box.querySelectorAll('button')].filter(b=>seen(b)&&!never.test(b.textContent.trim()||b.title)&&!never.test(b.title))); if(b){ const s=b.textContent.trim().slice(0,30)||b.title; log.push('press '+s); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); b.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})); b.click(); } }
        else if(r<.64){ const s=one([...box.querySelectorAll('input[type=range]')].filter(seen)); if(s){ log.push('slide '+s.ariaLabel); s.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); for(let i=0;i<3;i++){ s.value=+s.min+rnd()*(s.max-s.min); s.dispatchEvent(new Event('input',{bubbles:true})) } s.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); } }
        else if(r<.70){ const s=one([...box.querySelectorAll('input[type=checkbox],textarea,input.field')].filter(seen)); if(s){ log.push('type '+(s.ariaLabel??s.type)); if(s.type==='checkbox') s.click(); else { s.value=one(['','Test 123','بسم الله','<b>x</b>','#12ab3F','-5','9'.repeat(40)]); s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); } } }
        else if(box===document&&r<.90){ const t=one([...document.querySelectorAll('.timeline canvas,.frame.on i,.frames,.divider,.splitter')].filter(seen)); if(t){ const q=t.getBoundingClientRect(), x=q.x+rnd()*q.width, y=q.y+rnd()*q.height, dx=(rnd()-.5)*300, dy=(rnd()-.5)*160, far=rnd(); log.push('drag '+(t.dataset.how??t.parentElement.className)+(far<.3?' (tap)':'')); bump(t,x,y,'pointerdown'); if(far>=.3){ if(rnd()<.5) await new Promise(r=>setTimeout(r,340)); for(let i=1;i<=4;i++){ bump(t,x+dx*i/4,y+dy*i/4,'pointermove'); await new Promise(r=>setTimeout(r,16)) } bump(t,x+dx,y+dy,rnd()<.1?'pointercancel':'pointerup') } else bump(t,x,y,'pointerup') } }
        else if(rnd()<.5) key(one([' ','Delete','ArrowLeft','ArrowRight','s','+','-','Escape'])); else key(one(['z','z','y']),{ctrlKey:true});
      };`);
    const errors = [], empty = [];
    if (process.env.TAP) { await js(`ayah.pickClip(ayah.doc.audioClips[0])`); await until('ayah.captions', 'captions'); await js(`ayah.captions.showWords(true); const p=ayah.captions.tap; p.stopFinding(); p.choose(112,1); p.showSetup(false);`); }
    for (let i = 0; i < steps; i++) {
      await js('await window.step()'); await wait(12);
      const say = async what => { errors.push(what + '\n    after: ' + (await js('return window.log.slice(-9).join(" > ")'))); };
      const bad = await js('return window.sound()'); if (bad.length) { await say(bad.join('; ').slice(0, 400)); break; }
      if (i % 5 === 4) { // there and back
        const r = await js(`if(document.querySelector('dialog')) return null; const c=ayah.captions, U=()=>c?c.undo():ayah.undo(), R=()=>c?c.redo():ayah.redo(); if(ayah.player.playing) ayah.player.pause(); (c?c.timeline:ayah.timeline).stop(); if(c?(c.tapping&&c.root.dataset.tab==='captions')||!c.session.canUndo:!ayah.past.length) return null; const a=window.text(); U(); const b=window.text(); R(); const z=window.text(); return a===z?(a===b?'an empty step':null):'redo gives another project: '+[...a].findIndex((x,i)=>x!==z[i])+' '+a.slice(Math.max(0,[...a].findIndex((x,i)=>x!==z[i])-60)).slice(0,160)+' <> '+z.slice(Math.max(0,[...a].findIndex((x,i)=>x!==z[i])-60)).slice(0,160)`);
        if (r && r !== 'an empty step') { await say(r); break; } if (r) empty.push(await js('return window.log.slice(-6).join(" > ")'));
      }
    }
    if (empty.length) console.log(empty.length + ' undo steps that change nothing, first after: ' + empty[0]);
    await js(`document.querySelectorAll('dialog').forEach(d=>d.dispatchEvent(new Event('cancel',{cancelable:true}))); if(ayah.captions) ayah.closeCaptions(); await ayah.save()`); const was = await js('return window.text()');
    await cdp('Page.reload'); await wait(500); for (let i = 0; i < 100 && !(await js(`return !!document.querySelector('.project-open')`).catch(() => false)); i++) await wait(100); await js(`document.querySelector('.project-open').click()`); for (let i = 0; i < 100 && !(await js('return !!window.ayah')); i++) await wait(100);
    if (process.env.EXPORT && (await js('return ayah.player.end>0'))) { // whatever came out of it can be exported, all of it
      await js(`window.film=null; ayah.testExport(720,25).then(r=>{const v=document.createElement('video'); v.onloadedmetadata=()=>{window.film={long:v.duration,want:ayah.player.end}}; v.onerror=()=>{window.film={error:'not playable'}}; v.src=URL.createObjectURL(r.blob)},e=>{window.film={error:e.stack||String(e)}})`); await until('window.film', 'export', 120000); const f = await js('return window.film'); console.log('exported', JSON.stringify(f)); if (f.error || Math.abs(f.long - f.want) > 0.1) errors.push('export: ' + JSON.stringify(f));
    }
    const back = await js(`const d=ayah.doc; return JSON.stringify({...d,metadata:d.metadata.aspectRatio})`); if (back !== was) errors.push('after a reload it is another project');
    assert.deepEqual(errors, []);
  },
  // Moving things on the picture is never taken for dropping a file; real files still can be dropped.
  async drop({ js, begin, add, until, click, cdp, wait, size }) {
    await size(1366, 768, false); await begin(); await add(['a.mp4']); await wait(300); await click('Others'); await wait(200);
    await js(`[...document.querySelectorAll('.adds button')].find(b=>b.textContent==='Text').click(); window.seen=[]; new MutationObserver(()=>{if(ayah.root.classList.contains('dropping'))window.seen.push(1)}).observe(ayah.root,{attributes:true}); addEventListener('dragstart',e=>window.seen.push('drag '+e.defaultPrevented));`); await until(`document.querySelector('.frame')`, 'text'); await wait(250);
    const y0 = await js('return ayah.doc.elements[0].y'), m = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    for (const select of [false, true]) { // also with page text marked, as after a double click
      if (select) await js(`getSelection().selectAllChildren(document.body)`);
      const [x, y] = await js(`const r=document.querySelector('.frame').getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]`);
      await m('mousePressed', x, y); for (let i = 1; i <= 10; i++) { await m('mouseMoved', x + i * 3, y + i * 5); await wait(25); } console.log('while dragging', select ? 'with marked text:' : ':', JSON.stringify(await js('return window.seen'))); await m('mouseReleased', x + 30, y + 50); await wait(150);
    }
    assert.ok(!(await js('return window.seen.includes(1)')), '"Drop to add" came up'); assert.ok(await js('return ayah.doc.elements[0].y') > y0 + 0.15, 'moved both times');
    const drag = (type, file) => js(`const d=new DataTransfer(); ${file ? "d.items.add(new File(['x'],'a.txt'))" : "d.setData('text/plain','x')"}; ayah.stage.dispatchEvent(new DragEvent('${type}',{bubbles:true,cancelable:true,dataTransfer:d})); return ayah.root.classList.contains('dropping')`);
    assert.equal(await drag('dragover', false), false, 'text is not a file'); assert.equal(await drag('dragover', true), true, 'a file is'); assert.equal(await drag('dragleave', true), false, 'it goes away again');
  },
  // AI captions on one real recitation, phone size, start to finish.
  // AI_SOUND = a recitation (any sound file); AI_AYAH = "surah ayah" that must be in it. Downloads Nano from Hugging Face (494 MB).
  async ai({ js, begin, until, click, shot, wait, size, cdp }) {
    assert.ok(process.env.AI_SOUND, 'AI_SOUND = a recitation'); ff('-i', process.env.AI_SOUND, '-vn', '-ar', '44100', '-b:a', '128k', join(temp, 'r.mp3'));
    await begin(); await js(`const f=new File([await (await fetch('/r.mp3')).blob()],'r.mp3',{type:'audio/mpeg'}); await ayah.addFiles([f]);`);
    await click('Quran captions'); await until('ayah.captions', 'captions screen');
    const ua = await js('return navigator.userAgent'); await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36' });
    await click('AI captions'); await wait(400); assert.ok(await js(`return document.body.innerText.includes('AI captions need a computer')`), 'a phone is told'); await shot('ai-phone'); await click('Got it');
    await cdp('Emulation.setUserAgentOverride', { userAgent: ua.replace(/ Mobile/, '').replace(/\([^)]*\)/, '(Windows NT 10.0; Win64; x64)') }); await size(1366, 768, false); await wait(300);
    const t = Date.now(); await click('AI captions'); await wait(400); assert.ok(await js(`return document.body.innerText.includes('Download Nano?')`), 'asks before the download'); await shot('ai-ask'); await click('Download');
    await wait(1500); await shot('ai-busy'); await until('ayah.doc.manualCaptions.length', 'captions made', 900000); await wait(400);
    const r = await js(`return ayah.doc.manualCaptions.map(c=>[c.surah,c.ayah,c.startWord,c.endWord,+c.start.toFixed(2),+c.end.toFixed(2),c.letters?.length??0,c.doubts?.length??0].join(' '))`);
    console.log(((Date.now() - t) / 1000).toFixed(1) + ' s\n' + r.join('\n')); await shot('ai-list');
    if (process.env.AI_AYAH) assert.ok(r.some(x => x.startsWith(process.env.AI_AYAH + ' ')), 'the right ayahs'); assert.ok(r.every(x => { const [, , a, b] = x.split(' '); return a === b; }), 'word by word');
    const row = () => js(`return ayah.captions.timeline.host.blocks().length`);
    assert.equal(await row(), r.length); await js(`document.querySelector('.groups .nav button').click()`); await wait(400); assert.ok(await js(`return ayah.captions.tapping`), 'went back to the words'); await shot('ai-back'); assert.equal(await row(), r.length, 'still on the timeline after going back'); await js(`ayah.captions.showWords(false)`); await wait(200);
    await js('ayah.captions.toggle()'); await wait(1300); await shot('ai-letters'); await js('ayah.player.pause()');
    await size(1366, 768, false); await wait(500); await shot('ai-desktop'); await click('Undo'); assert.equal(await js('return ayah.doc.manualCaptions.length'), 0);
  },
  // Start, create, reopen: also for the finished build (AYAH_BUILT=1).
  async start({ js, begin, cdp, until, shot }) {
    await begin(); await cdp('Page.reload'); await until(`document.querySelector('.project-open')`, 'project kept'); await js(`document.querySelector('.project-open').click()`); await until('window.ayah', 'opened again'); await shot('start');
  },
  async capture({ js, begin, add, until }) {
    await begin(); await add(['a.mp4']);
    console.log(await js(`
      const M=ayah, G=M.gpu.constructor, c=new OffscreenCanvas(64,64), g=new G(c,()=>null), out=[];
      for (const col of ['#ff0000','#00ff00','#0000ff','#ffffff']) {
        g.render({doc:{...M.doc,videoClips:[],elements:[],overlays:[]},time:0,picture:null,pictureSize:[1,1],serial:0,back:col,caption:null,local:null});
        const f=new VideoFrame(c,{timestamp:0}), t=new OffscreenCanvas(1,1).getContext('2d'); t.drawImage(f,0,0,1,1); out.push(col+' -> '+[...t.getImageData(0,0,1,1).data].slice(0,3).join()); f.close();
        await new Promise(r=>setTimeout(r));
      }
      return out.join('\\n');`));
    // timestamps the demuxer gives
    console.log(await js(`const f=await ayah.testFrames(ayah.doc.videoClips[0],[0,0.04,0.08,0.5,0.52,0.56]); return JSON.stringify(f)`));
  },
  async export({ js, begin, add, caption, until }) {
    await begin(); await add(['a.mp4', 'b.mp4', 'c.mp3']); await js(caption);
    await js(`ayah.doc.overlays.push({type:'textGold',enabled:true,values:{values:[]}},{type:'words',enabled:false,values:{values:[{key:'highlight',value:'Colour'}]}}); ayah.touchLook();`);
    await js(`window.done=null; ayah.testExport(720,25).then(async r=>{const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));window.done={data:btoa(s),took:r.took,seconds:r.seconds}},e=>{window.done={error:e.stack||e.message}})`);
    await until('window.done', 'export', 140000);
    const r = await js('return window.done');
    assert.ok(!r.error, r.error);
    const file = join(out, part + '.mp4');
    writeFileSync(file, Buffer.from(r.data, 'base64'));
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', file]));
    const v = probe.streams.find(s => s.codec_type === 'video'), a = probe.streams.find(s => s.codec_type === 'audio');
    console.log(`${r.seconds.toFixed(1)} s of video in ${r.took.toFixed(1)} s:`, v.codec_name, v.width + 'x' + v.height, v.nb_read_frames + ' frames', a?.codec_name, a?.duration);
    assert.deepEqual([v.codec_name, v.width, v.height, Number(v.nb_read_frames), a.codec_name], ['h264', 1280, 720, 225, 'aac']);
    assert.ok(Math.abs(Number(a.duration) - 9) < 0.15);
    // Frame by frame against the source: the picture above the captions must be nearest to the source frame of the same number.
    const grab = (f, k, scale) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `select=eq(n\\,${k}),${scale ? 'scale=1280:720:flags=bilinear,' : ''}crop=1280:360:0:0,scale=160:45,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1e7 });
    for (const k of [13, 63, 138]) {
      const x = grab(file, k), near = [-2, -1, 0, 1, 2].map(o => { const y = grab(join(temp, 'a.mp4'), k + o, true); return +(x.reduce((s, z, i) => s + Math.abs(z - y[i]), 0) / x.length).toFixed(2); });
      console.log(`frame ${k}, difference to source frames 2 before .. 2 after:`, near.join(' '));
      assert.equal(near.indexOf(Math.min(...near)), 2, 'another frame than asked for');
      assert.ok(near[2] < 4);
    }
    const tone = (from, hz) => Number(/mean_volume: (-?[\d.]+)/.exec(spawnSync('ffmpeg', ['-ss', String(from), '-t', '1', '-i', file, '-af', `bandpass=f=${hz}:w=30,volumedetect`, '-f', 'null', '-']).stderr)[1]);
    const levels = [tone(1, 440), tone(7, 440), tone(1, 880), tone(7, 880), tone(0.1, 300)];
    console.log('sound 440 Hz then 880 Hz:', levels.join(' '));
    assert.ok(levels[0] > levels[1] + 15 && levels[3] > levels[2] + 15 && levels[4] > -45);
    for (const t of [1, 3, 8]) execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', file, '-frames:v', '1', join(out, `${part}-${t}.png`)]);
  },
  // A video trimmed without re-encoding holds pictures and sound from before 0. The exported file must show and play what the <video> element does for the original.
  // Every picture tells its number in the whole video by two brightnesses (sixteens left, ones right), the sound its time by its pitch (400 Hz + 400 Hz a second).
  async trimmed({ js, begin, add, until }) {
    const whole = join(temp, 'whole.mp4'), cut = join(temp, 'cut.mp4'), file = join(out, 'trimmed.mp4');
    ff('-f', 'lavfi', '-i', "color=c=black:s=320x180:r=25:d=8,format=yuv420p,geq=lum='16+14*if(lt(X,W/2),floor(N/16),mod(N,16))':cb=128:cr=128", '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*(400*t+200*t*t))':d=8:s=44100", '-c:v', 'libx264', '-g', '50', '-sc_threshold', '0', '-crf', '10', '-c:a', 'aac', '-b:a', '160k', whole);
    ff('-ss', '2.6', '-i', whole, '-c', 'copy', cut);
    const first = k => Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', k, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', cut]).toString().split(/[\s,]+/).filter(Boolean).reduce((a, b) => Math.min(a, b)));
    const starts = [first('v'), first('a')]; console.log('the trimmed video begins at (picture, sound):', starts.join(' ')); assert.ok(starts[0] < -0.2 && starts[1] < -0.01, 'both tracks must begin before 0');
    await begin(); await add(['cut.mp4']);
    await js(`window.done=null; ayah.testExport(720,25).then(async r=>{const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));window.file=r.blob;window.done={data:btoa(s)}},e=>{window.done={error:e.stack||e.message}})`);
    await until('window.done', 'export', 60000); const done = await js('return window.done'); assert.ok(!done.error, done.error); writeFileSync(file, Buffer.from(done.data, 'base64'));
    const times = [0.02, 0.5, 1.3, 2.5, 3.7, 4.9], shown = which => js(`const v=document.createElement('video'); v.muted=true; v.src=URL.createObjectURL(${which}); await new Promise((y,n)=>{v.onloadeddata=y;v.onerror=()=>n(new Error('not playable'))});
      const g=new OffscreenCanvas(320,180).getContext('2d',{willReadFrequently:true}), out=[], level=x=>{const p=g.getImageData(x,60,60,60).data; let s=0; for(let i=0;i<p.length;i+=4) s+=p[i+1]; return Math.round(s/(p.length/4)*219/255/14)};
      for(const t of ${JSON.stringify(times.map(t => t + 0.001))}){ v.currentTime=t; await new Promise(y=>v.onseeked=y); g.drawImage(v,0,0,320,180); out.push(level(50)*16+level(210)); } return out;`);
    const source = `await (await fetch('/cut.mp4')).blob()`, want = await shown(source), got = await shown('window.file'); console.log('picture shown, original / exported:', want.join(' '), '/', got.join(' '));
    // The original's sound as the element really plays it, from its first sound on (= 0).
    const played = await js(`const v=document.createElement('video'); v.src=URL.createObjectURL(${source}); await new Promise(y=>v.oncanplaythrough=y); const c=new AudioContext({sampleRate:48000}); await c.resume();
      const n=c.createScriptProcessor(4096,1,1), all=[]; n.onaudioprocess=e=>all.push(new Float32Array(e.inputBuffer.getChannelData(0))); c.createMediaElementSource(v).connect(n); n.connect(c.destination);
      await v.play(); await new Promise(y=>v.onended=y); await new Promise(y=>setTimeout(y,300)); const x=new Float32Array(await new Blob(all).arrayBuffer()), from=x.findIndex(v=>Math.abs(v)>0.02), b=new Uint8Array(x.buffer,from*4); let s=''; for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768)); return btoa(s);`);
    const floats = b => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))), original = floats(Buffer.from(played, 'base64')), exported = floats(execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '1', '-f', 'f32le', '-'], { maxBuffer: 1e8 }));
    const heard = (x, t) => { const z = []; for (let i = Math.round((t - 0.04) * 48000); i < (t + 0.04) * 48000; i++) if (x[i] < 0 && x[i + 1] >= 0) z.push(i + x[i] / (x[i] - x[i + 1])); return ((z.length - 1) * 48000 / (z.at(-1) - z[0]) - 400) / 400 - ((z[0] + z.at(-1)) / 96000 - t); }; // the place in the whole video, by the pitch
    const at = times.filter(t => t > 0.1).map(t => [t, heard(original, t), heard(exported, t)]); console.log('sound: at / place in the whole video, original / exported:', at.map(a => a.map(x => x.toFixed(3)).join(' / ')).join(', '));
    want.forEach((f, i) => assert.ok(Math.abs(f - (65 + Math.floor(times[i] * 25))) <= 1, 'the element shows the picture of its time: ' + f));
    want.forEach((f, i) => assert.ok(Math.abs(f - got[i]) <= 1, `picture at ${times[i]} s: ${f} in the original, ${got[i]} in the exported file`));
    for (const [t, a, b] of at) assert.ok(Math.abs(a - b) < 0.03, `sound at ${t} s: ${a.toFixed(3)} in the original, ${b.toFixed(3)} in the exported file`);
    assert.ok(exported.findIndex(v => Math.abs(v) > 0.02) < 0.03 * 48000, 'silence at the start of the exported file');
  },
  // Light on black: earphones before the recitation, then person and text; every canvas shape; how dust, heat wave and glow behave; stickers; Remove background.
  async light({ js, begin, add, caption, until, wait, click, shot, size }) {
    const first = (start, end) => js(`ayah.doc.manualCaptions=[{...ayah.doc.manualCaptions[0],surah:3,ayah:185,startWord:0,endWord:3,start:${start},end:${end}}]; ayah.touchLook();`);
    const parts = () => js(`return Object.fromEntries(ayah.doc.elements.filter(e=>e.part).map(e=>[e.part,{id:e.id,start:e.start,end:e.end,text:e.text,media:e.mediaAssetId,y:e.y,size:e.size,cut:e.cutFrom??''}]))`);
    await size(1366, 768, false); await begin(); await add(['a.mp4']); await js(caption); await first(5, 5.8);
    await js(`ayah.player.seekTo(2.5); ayah.pickClip(ayah.doc.videoClips[0])`); await until('ayah.captions', 'captions screen');
    const apply = async () => { await click('Templates and presets'); await js(`ayah.doc.templateId=''`); await click('Light on black'); await until(`ayah.doc.templateId==='light'`, 'template in the project'); await until(`['builtin:person','builtin:earphones'].every(i=>ayah.doc.elements.every(e=>e.mediaAssetId!==i)||ayah.lib.still(i))`, 'its pictures'); await wait(1500); };
    // What each part adds to the finished picture at a time: how many points of 640 x 360 it changes.
    const seen = times => js(`const M=ayah, w=640,h=360, G=M.gpu.constructor, A=new G(new OffscreenCanvas(w,h),M.lib.still), pic=M.rawPicture(), out={}; M.touchLook();
      const get=(doc,t)=>{ A.render({doc,time:t,...pic,caption:null,local:null}); const p=new Uint8Array(w*h*4); A.gl.readPixels(0,0,w,h,A.gl.RGBA,A.gl.UNSIGNED_BYTE,p); return p };
      get(M.doc,1); await new Promise(r=>setTimeout(r,300));
      for(const t of ${JSON.stringify(times)}) for(const e of M.doc.elements.filter(e=>e.part)){ M.touchLook(); const p=get(M.doc,t); M.touchLook(); const q=get({...M.doc,elements:M.doc.elements.filter(x=>x!==e)},t); let n=0; for(let i=0;i<p.length;i+=4) n+=Math.abs(p[i]-q[i])>8; (out[e.part]??={})[t]=n; }
      M.touchLook(); A.dispose(); return out;`);
    await apply(); await shot('light-app');
    let p = await parts(), s = await seen([2.5, 4.7, 5.5]); console.log(JSON.stringify(p), JSON.stringify(s));
    assert.deepEqual(Object.keys(p).sort(), ['earphones', 'hint', 'person']); assert.match(p.hint.text, /EARPHONES/);
    assert.ok(p.earphones.start <= 0.5 && p.earphones.end < 5 && p.hint.end === p.earphones.end && p.person.start >= p.earphones.end && p.person.start < 5, 'earphones, then the person, then the recitation');
    assert.ok(s.earphones[2.5] > 1000 && s.hint[2.5] > 200 && s.person[2.5] === 0, 'earphones and hint before the recitation'); assert.deepEqual([s.earphones[5.5], s.hint[5.5]], [0, 0], 'gone when the person shows'); assert.ok(s.person[5.5] > 5000, 'the person shows');
    assert.deepEqual([s.earphones[4.7], s.hint[4.7], s.person[4.7]], [0, 0, 0], 'never both at once');
    await first(0.2, 5.8); await apply(); p = await parts(); s = await seen([1, 5.5]); console.log(JSON.stringify(p), JSON.stringify(s));
    assert.deepEqual(Object.keys(p), ['person'], 'no time for earphones'); assert.equal(p.person.start, 0); assert.ok(s.person[1] > 5000);

    // Every canvas shape: no WebGL error, the export draws the same, no letter on the person's head.
    const r = await js(`const M=ayah, out={}, nums=[], texts=[], glow=[]; cancelAnimationFrame(M.raf); const pic=M.rawPicture(), G=M.gpu.constructor, black={picture:null,pictureSize:[1,1],serial:0,back:'#000000'}, W=ms=>new Promise(r=>setTimeout(r,ms));
      const read=(x,w,h,input)=>{ x.render({local:null,...input}); const g=x.gl,p=new Uint8Array(w*h*4); g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,p); return p };
      const png=(p,w,h)=>{ const d=new ImageData(w,h); for(let y=0;y<h;y++) d.data.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4); const c=document.createElement('canvas'); c.width=w; c.height=h; c.getContext('2d').putImageData(d,0,0); return c.toDataURL('image/png') };
      const box=(w,h,f)=>{ let x0=w,x1=-1,y0=h,y1=-1; for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(f((y*w+x)*4)){ x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,h-1-y); y1=Math.max(y1,h-1-y) } return [x0/w,x1/w,y0/h,y1/h] };
      for(const [a,n,w,h] of [[0,'wide',1280,720],[1,'square',720,720],[2,'tall',720,900],[3,'phone',720,1280]]){ M.doc.metadata.aspectRatio=a; M.testTemplate('light'); const cap=M.doc.manualCaptions[0], A=new G(new OffscreenCanvas(w,h),M.lib.still), B=new G(new OffscreenCanvas(w,h),M.lib.still); B.fixed=true;
        const full={doc:M.doc,time:3,...pic,caption:cap}; read(A,w,h,full); await W(500); const p=read(A,w,h,full), q=read(B,w,h,full); let far=0; for(let i=0;i<p.length;i++) far=Math.max(far,Math.abs(p[i]-q[i])); nums.push([n,far,A.gl.getError(),B.gl.getError()]); out[n]=png(p,w,h);
        const person=M.doc.elements.find(e=>e.part==='person'), only=(elements,overlays)=>({...M.doc,elements,overlays}), glowing=M.doc.overlays.filter(o=>o.type==='nvGlow');
        const still=async (doc,caption)=>{ let b; for(let k=0;k<3;k++){ M.touchLook(); b=read(A,w,h,{doc,time:3,...black,caption}); if(k<2) await W(200); } return b };
        const body=await still(only([{...person,glow:0}],[]),null), pb=box(w,h,i=>body[i]>40), headEnd=pb[2]+(person.size*0.22*Math.min(w,h)/h)*0.55, head=box(w,h,i=>body[i]>40&&1-Math.floor(i/4/w)/h<headEnd);
        for(const [name,s,ay,to] of [['short',3,185,3],['one',112,1,3],['two',5,74,4]]){ const ink=await still(only([],[]),{...cap,surah:s,ayah:ay,startWord:0,endWord:to}); let on=0; for(let i=0;i<ink.length;i+=4) on+=ink[i]>60&&body[i]>40&&1-Math.floor(i/4/w)/h<headEnd; texts.push([n,name,on,box(w,h,i=>ink[i]>60),head]); }
        // Glow: how much lighter the black gets 3 to 10 points beside the letters, and beside the person
        for(const [name,els,c] of [['text',[],cap],['person',[{...person,glow:0}],null]]){ const off=await still(only(els,[]),c), on=await still(only(els,glowing),c); let sum=0,count=0,far0=0,farN=0; const lit=new Uint8Array(w*h); for(let i=0;i<w*h;i++) lit[i]=off[i*4]>8; const near=(x,y,d)=>{ for(const [dx,dy] of [[d,0],[-d,0],[0,d],[0,-d]]) if(x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h&&lit[(y+dy)*w+x+dx]) return true; return false };
          for(let y=0;y<h;y++) for(let x=0;x<w;x++){ if(lit[y*w+x]||near(x,y,1)||near(x,y,2)) continue; if(near(x,y,6)){ sum+=on[(y*w+x)*4]-off[(y*w+x)*4]; count++; } } glow.push([n,name,+(sum/count).toFixed(1),count]); }
        A.dispose(); B.dispose(); }
      M.doc.metadata.aspectRatio=0; M.testTemplate('light');
      // Heat wave: where a level line and an upright line stand in a drawn picture, over time.
      const w=1280,h=720, X=new G(new OffscreenCanvas(w,h),M.lib.still), lines=new OffscreenCanvas(w,h), g=lines.getContext('2d'), alone=type=>({...M.doc,elements:[],overlays:M.doc.overlays.filter(o=>o.type===type)}); g.fillStyle='#000'; g.fillRect(0,0,w,h); g.fillStyle='#fff'; g.fillRect(0,h/2-10,w,20); g.fillRect(200,0,20,h);
      const middle=(p,at,n)=>{ let a=0,b=0; for(let i=0;i<n;i++){ const v=p[at(i)*4]; a+=v; b+=v*i } return b/a }, wave=[]; M.touchLook();
      for(let k=0;k<=80;k++){ const p=read(X,w,h,{doc:alone('nvHeatWave'),time:k*0.05,picture:lines,pictureSize:[w,h],serial:7,back:'#000000',caption:null}); wave.push([middle(p,i=>i*w+640,h),middle(p,i=>100*w+i,w)]); }
      // Dust on black: by how much the picture has to be moved to lie best on the one 0.1 s later (up = more).
      const score=new Float64Array(61); let dots=0; M.touchLook(); for(const t of [1,2,3,4,5]){ const [a,b]=[t,t+0.1].map(time=>read(X,w,h,{doc:alone('fxDust'),time,...black,caption:null})); for(let i=0;i<a.length;i+=4) dots+=a[i]>40; for(let y=30;y<h-30;y++) for(let x=0;x<w;x++){ const v=a[(y*w+x)*4]; if(v>12) for(let d=-30;d<=30;d++) score[d+30]+=v*b[((y+d)*w+x)*4]; } }
      const e=X.gl.getError(); X.dispose(); M.touchLook(); M.tick(performance.now()); return {out,nums,texts,glow,wave,score:[...score],dots,e};`);
    for (const [k, v] of Object.entries(r.out)) writeFileSync(join(out, 'light-' + k + '.png'), Buffer.from(v.split(',')[1], 'base64'));
    for (const [n, far, a, b] of r.nums) { console.log(`${n}: preview and export differ by ${far}`); assert.deepEqual([a, b], [0, 0], n + ': WebGL error'); assert.ok(far <= 2, n + ': the export looks the same'); }
    for (const [n, name, on, t, head] of r.texts) { console.log(`${n} ${name}: text x ${t.slice(0, 2).map(v => v.toFixed(3))} y ${t.slice(2).map(v => v.toFixed(3))}, head x ${head.slice(0, 2).map(v => v.toFixed(3))} y ${head.slice(2).map(v => v.toFixed(3))}`); assert.ok(t[1] > t[0] && head[1] > head[0], n + ' ' + name + ': both drawn'); assert.equal(on, 0, n + ' ' + name + ': letters on the head'); assert.ok(t[1] < head[0] || t[3] < head[2], n + ' ' + name + ': text beside or above the head'); }
    for (const [n, name, more] of r.glow) { console.log(`${n}: beside the ${name} ${more} lighter`); assert.ok(more > 3, n + ': glow around the ' + name); }
    { const y = r.wave.map(v => v[0]), x = r.wave.map(v => v[1]), swing = (Math.max(...y) - Math.min(...y)) / 2 / 720, side = Math.max(...x) - Math.min(...x);
      let best = [Infinity, 0]; for (let T = 1.5; T < 4; T += 0.01) { let a = 0, b = 0, m = y.reduce((q, v) => q + v, 0) / y.length; const c = y.map((_, k) => Math.cos(2 * Math.PI * k * 0.05 / T)), d = y.map((_, k) => Math.sin(2 * Math.PI * k * 0.05 / T)); for (let pass = 0; pass < 20; pass++) { a = y.reduce((q, v, k) => q + (v - m - b * d[k]) * c[k], 0) / c.reduce((q, v) => q + v * v, 0); b = y.reduce((q, v, k) => q + (v - m - a * c[k]) * d[k], 0) / d.reduce((q, v) => q + v * v, 0); m = y.reduce((q, v, k) => q + v - a * c[k] - b * d[k], 0) / y.length; } const off = y.reduce((q, v, k) => q + (v - m - a * c[k] - b * d[k]) ** 2, 0); if (off < best[0]) best = [off, T]; }
      console.log(`heat wave: ${(swing * 100).toFixed(2)} % of the height either way, one swing in ${best[1].toFixed(2)} s, sideways ${side.toFixed(2)} points`); assert.ok(Math.abs(swing - 0.009) < 0.0007, 'height of the wave'); assert.ok(Math.abs(best[1] - 2.95) < 0.05, 'time of one swing'); assert.ok(side < 0.1, 'up and down only'); }
    { const top = r.score.indexOf(Math.max(...r.score)) - 30, up = r.score.slice(31).reduce((a, b) => a + b, 0), down = r.score.slice(0, 30).reduce((a, b) => a + b, 0); console.log(`dust: ${r.dots} bright points in 5 pictures, ${top} points higher after 0.1 s, up ${(up / down).toFixed(2)} x as good as down`); assert.equal(r.e, 0); assert.ok(r.dots > 50, 'dust is there'); assert.ok(top >= 4 && top <= 18 && up > down * 1.2, 'dust rises'); }

    // Stickers: earphones where the playhead stands, undo takes them away.
    await js(`ayah.closeCaptions(); ayah.player.seekTo(1.5)`); await wait(300); const before = await js('return JSON.stringify(ayah.doc.elements)'); await click('Others'); await wait(200); await click('Earphones'); await wait(300); await shot('light-sticker');
    const e = await js('return ayah.doc.elements.at(-1)'); assert.equal(e.mediaAssetId, 'builtin:earphones'); assert.ok(Math.abs(e.start - 1.5) < 0.05 && Math.abs(e.end - e.start - 4) < 1e-6, 'at the playhead, 4 s'); assert.ok(e.glow > 0 && e.fadeIn > 0 && e.fadeOut > 0, 'glow and fades'); assert.equal(await js('return ayah.thing'), e.id, 'its settings are open');
    await click('Undo'); await wait(200); assert.equal(await js('return JSON.stringify(ayah.doc.elements)'), before, 'undo takes the sticker away');

    // Remove background. No photo of a person here: what is see-through stays, and where nothing stands out it says so (a bare sky; the model also takes a flower for the thing to keep).
    const choose = (button, make) => js(`const file=await (async()=>{${make}})(), was=HTMLInputElement.prototype.click; HTMLInputElement.prototype.click=function(){ if(this.type!=='file') return was.call(this); const d=new DataTransfer(); d.items.add(file); this.files=d.files; this.onchange(); }; try { const b=[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.textContent.trim()==='${button}'); if(!b) throw new Error('no button ${button}'); b.click(); } finally { HTMLInputElement.prototype.click=was; }`);
    const clear = `const c=new OffscreenCanvas(300,600),g=c.getContext('2d'); g.fillStyle='#c08040'; g.beginPath(); g.ellipse(150,330,110,270,0,0,7); g.fill(); return new File([await c.convertToBlob({type:'image/png'})],'clear.png',{type:'image/png'})`;
    const said = async (what, title, ms) => { await until(`[...document.querySelectorAll('dialog')].some(d=>d.textContent.includes(${JSON.stringify(title)}))`, what, ms); const t = await js(`return [...document.querySelectorAll('dialog')].map(d=>d.textContent).join(' | ')`); await click('Got it'); await wait(200); return t; };
    const old = (await parts()).person, room = o => js(`const e=ayah.doc.elements.find(e=>e.id==='${o.id}'), m=ayah.doc.media.find(m=>m.id===e.mediaAssetId), k=m?m.pixelHeight/m.pixelWidth:1, high=e.size*0.22*k; return [high,e.y+high/2]`), stood = await room(old);
    await js(`ayah.elements.select('${old.id}')`); await wait(200); await choose('Choose the picture', clear); await until(`ayah.doc.elements.find(e=>e.id==='${old.id}').mediaAssetId!=='builtin:person'`, 'own picture'); await until(`!document.querySelector('dialog')`, 'the cut-out has looked at it'); await wait(300);
    const own = (await parts()).person, stands = await room(own); assert.equal(own.cut, '', 'a see-through picture is not cut'); assert.ok(stands.every((v, i) => Math.abs(v - stood[i]) < 0.002), 'as high as before, feet at the same place: ' + stood + ' ' + stands);
    await click('Remove background'); assert.match(await said('answer for a see-through picture', 'Nothing to remove'), /already has a see-through background/); assert.deepEqual((await parts()).person, own, 'left as it is');
    await choose('Picture', `const c=new OffscreenCanvas(900,900),g=c.getContext('2d'),l=g.createLinearGradient(0,0,0,900); l.addColorStop(0,'#7fa6c9'); l.addColorStop(1,'#d8c9a8'); g.fillStyle=l; g.fillRect(0,0,900,900); return new File([await c.convertToBlob({type:'image/jpeg'})],'sky.jpg',{type:'image/jpeg'})`); await until(`ayah.doc.elements.at(-1).kind==='logo'&&!ayah.doc.elements.at(-1).part`, 'picture without a person'); await wait(300);
    const plain = await js('return JSON.stringify([ayah.doc.elements, ayah.doc.media])'); await click('Remove background'); const answer = await said('answer for a picture without a person', 'Background not removed', 60000); console.log(answer); assert.match(answer, /No person was found/); assert.equal(await js('return JSON.stringify([ayah.doc.elements, ayah.doc.media])'), plain, 'left as it is'); await shot('light-cutout');

    // A short film: the earphones, then person and text.
    await js(`ayah.section('main'); ayah.doc.elements=[]; ayah.doc.videoClips[0].sourceOut=4;`); await first(2.4, 3.9); await js(`ayah.testTemplate('light')`); await wait(300); console.log(JSON.stringify(await parts()));
    await js(`window.done=null; ayah.testExport(720,25).then(async r=>{const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768)); const v=document.createElement('video'); v.muted=true; v.src=URL.createObjectURL(r.blob); await new Promise((y,n)=>{v.onloadeddata=y;v.onerror=()=>n(new Error('not playable'))}); await v.play(); const from=v.currentTime; await new Promise(y=>setTimeout(y,700)); window.done={data:btoa(s),took:r.took,seconds:r.seconds,played:v.currentTime-from}},e=>{window.done={error:e.stack||String(e)}})`);
    await until('window.done', 'export', 120000); const x = await js('return window.done'); assert.ok(!x.error, x.error); const file = join(out, 'light.mp4'); writeFileSync(file, Buffer.from(x.data, 'base64'));
    const v = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_streams', '-of', 'json', file])).streams[0]; console.log(`${x.seconds} s of video in ${x.took.toFixed(1)} s, ${v.codec_name} ${v.width}x${v.height}, ${v.nb_read_frames} frames, played ${x.played.toFixed(2)} s`); assert.deepEqual([v.codec_name, v.width, v.height, Number(v.nb_read_frames)], ['h264', 1280, 720, 100]); assert.ok(x.played > 0.3, 'plays');
    // how many light points in the middle (earphones), on the left (text) and on the right (person)
    const lit = t => { const b = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=320:180,format=gray', '-f', 'rawvideo', '-']), n = [0, 0, 0]; ff('-ss', String(t), '-i', file, '-frames:v', '1', join(out, `light-export-${t}.png`)); for (let y = 0; y < 180; y++) for (let q = 0; q < 320; q++) if (b[y * 320 + q] > 90) n[q < 110 ? 0 : q < 210 ? 1 : 2]++; return n; };
    const early = lit(1.2), late = lit(3.4); console.log('light points left, middle, right:', early.join(' '), 'then', late.join(' ')); assert.ok(early[1] > 150 /* measured 300, without them 12 */ && early[2] < 60, 'earphones first, no person'); assert.ok(late[0] > 100 && late[2] > 2000, 'then text and person');
  },
};

const wait = ms => new Promise(r => setTimeout(r, ms));
let failed = false;
let patience = 1; // 4 without a graphics card: everything is drawn by the processor then
const guarded = () => setTimeout(() => { console.error(part + ': took too long'); stop(1); }, 170000 * patience);
let guard = guarded();
function stop(code) { clearTimeout(guard); chrome.kill(); server.kill(); setTimeout(() => { try { rmSync(temp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Chrome may still hold its profile: it is in the temp folder */ } process.exit(code); }, 600); }

try {
  await new Promise((ok, no) => { server.stdout.on('data', d => String(d).includes('http://') && ok()); server.once('exit', () => no(new Error('the server did not start'))); });
  let target;
  for (let i = 0; i < 60 && !target; i++) { await wait(200); target = await fetch(`http://127.0.0.1:${debug}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(ok => { ws.onopen = ok; });
  let id = 0;
  const calls = new Map(), errors = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) { const c = calls.get(d.id); calls.delete(d.id); if (d.error) c.no(new Error(d.error.message)); else c.ok(d.result); }
    if (d.method === 'Runtime.exceptionThrown') { // ours come from app.js; the injected scripts sit in the page itself
      const e = d.params.exceptionDetails, text = e.exception?.description ?? e.text;
      if (/app\.js|finder\.js|part-/.test(text + (e.url ?? ''))) errors.push(text); else console.log('(not ours)', text.split('\n')[0]);
    }
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
  };
  const cdp = (method, params = {}) => new Promise((ok, no) => { calls.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); });
  const js = async code => { const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  const shot = async name => writeFileSync(join(out, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const size = (width, height, mobile) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const until = async (code, what, ms = 20000) => { for (const end = Date.now() + ms * patience; Date.now() < end; await wait(60)) if (await js('return !!(' + code + ')')) return; throw new Error('never happened: ' + what); };
  const click = text => js(`const all=[...document.querySelectorAll('dialog button, button')].filter(b=>b.offsetParent!==null||b.closest('dialog'));const b=all.find(b=>b.textContent.trim()===${JSON.stringify(text)}||b.title===${JSON.stringify(text)}); if(!b) throw new Error('no button: '+${JSON.stringify(text)}); b.click();`);
  const add = names => js(`const f=await Promise.all(${JSON.stringify(names)}.map(async n=>new File([await (await fetch('/'+n)).blob()],n,{type:n.endsWith('mp3')?'audio/mpeg':'video/mp4'}))); await ayah.addFiles(f);`);
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
  await cdp('Network.setBlockedURLs', { urls: ['*adblock360*'] }); // a program on the development PC that writes into every page
  await size(390, 844, true);
  await cdp('Page.navigate', { url: `http://localhost:${port}/` });
  await until(`document.querySelector('.home button')`, 'home screen');
  if (await js(`const g=new OffscreenCanvas(1,1).getContext('webgl2'), i=g?.getExtension('WEBGL_debug_renderer_info'); return /swiftshader|llvmpipe|basic render/i.test(g?.getParameter(i?i.UNMASKED_RENDERER_WEBGL:g.RENDERER)??'')`)) { patience = 4; clearTimeout(guard); guard = guarded(); console.log('no graphics card: time limits x4'); }
  const begin = async () => { await click('New project'); await js(`document.querySelector('dialog input').value='Test video'`); await click('Create project'); await until('window.ayah', 'editor'); };
  // Four captions of al-Fatihah on the first clip, words timed.
  const caption = `const d=ayah.doc, c=d.videoClips[0], cap=(i,ayah,to,a,b)=>({id:'cap'+i,kind:0,mediaId:c.id,surah:1,ayah,startWord:0,endWord:to,phraseKey:'',phraseWords:0,start:a,end:b,hasPlacement:false,placement:null,arabicStyle:{values:[]},translationStyle:{values:[]},overlayStyle:{values:[]},translationText:'',wordCuts:[],wordEnds:[]});
    d.manualCaptions.push(cap(1,1,3,0.2,2),cap(2,2,3,2,4),cap(3,3,1,4,5.8)); d.activeCaptionMediaId=c.id;`;
  await PARTS[part]({ js, shot, size, until, click, add, begin, caption, cdp, wait });
  assert.deepEqual(errors, [], 'errors in the page');
  console.log(part + ': passed');
} catch (e) { failed = true; console.error(part + ': FAILED\n' + (e.stack ?? e)); }
stop(failed ? 1 : 0);
