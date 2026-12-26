// Runs in a worker: Nano (onnxruntime-web) under the phone app's own code (nano.js, compiled from its Kotlin by build.sh).
// Messages in: {init:{parts, encoder, decoder}} | {id, pcm}   out: {ready} | {id, stage, part} | {id, json} | {id, error} | {broken}
let sessions={},files=null,now=0
const post=m=>self.postMessage(m)
self.nanoFile=n=>files[n]
self.nanoSay=l=>{if(l.startsWith('P ')){const k=l.lastIndexOf('|');post({id:now,stage:l.slice(2,k),part:+l.slice(k+1)})}}
self.ortTensor=(t,d,s)=>new ort.Tensor(t,d,Array.from(s))
self.ortRun=(n,feeds)=>sessions[n].run(feeds)
// the 4-bit weights as plain numbers, once (decoder.py)
function unpack(src,r){const out=new Uint8Array(r.size),at=p=>new DataView(src.buffer,src.byteOffset+p)
 for(const p of r.parts){if(p.copy!==undefined){out.set(src.subarray(p.copy,p.copy+p.bytes),p.to);continue}
  const {K,N}=p,w=new Float32Array(out.buffer,p.to,K*N),B=K/32,sc=at(p.scale),row=new Float32Array(K)
  for(let n=0;n<N;n++){for(let b=0;b<B;b++){const s=sc.getFloat32((n*B+b)*4,true),zi=n*Math.ceil(B/2)+(b>>1),z=p.zero===undefined?8:(src[p.zero+zi]>>(b&1?4:0))&15,q=p.q+(n*B+b)*16
    for(let i=0;i<16;i++){const v=src[q+i];row[b*32+i*2]=((v&15)-z)*s;row[b*32+i*2+1]=((v>>4)-z)*s}}
   for(let k=0,o=n;k<K;k++,o+=N)w[o]=row[k]}}
 return out}
self.onmessage=async e=>{const m=e.data
 try{if(m.init){const {parts,encoder,decoder}=m.init;files=parts;ort.env.wasm.wasmBinary=parts['ort.wasm'].buffer;ort.env.wasm.wasmPaths={mjs:URL.createObjectURL(new Blob([parts['ort.mjs']],{type:'text/javascript'}))}
   ort.env.wasm.numThreads=self.crossOriginIsolated?Math.min(4,navigator.hardwareConcurrency||1):1
   const open=(b,o)=>ort.InferenceSession.create(b,{executionProviders:['wasm'],...o})
   sessions['encoder.onnx']=await open(new Uint8Array(await encoder.arrayBuffer()));post({loading:.6})
   const r=JSON.parse(new TextDecoder().decode(parts['recipe.json']));if(decoder.size!==r.source)throw Error('decoder.onnx is not the file this page was made for.')
   sessions['decoder.onnx']=await open(parts['decoder.onnx'],{externalData:[{path:'weights',data:unpack(new Uint8Array(await decoder.arrayBuffer()),r)}]});delete parts['ort.wasm'];main([]);post({ready:true});return}
  now=m.id;nanoHear(new Uint8Array(m.pcm.buffer,m.pcm.byteOffset,m.pcm.byteLength),json=>post({id:m.id,json}),error=>post({id:m.id,error}))
 }catch(x){post(m.init?{broken:String(x&&x.message||x)}:{id:m.id,error:String(x&&x.message||x)})}}
