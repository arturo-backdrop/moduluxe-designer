const fs=require('fs'),{spawn}=require('child_process'),{chromium}=require('playwright');
const REPO='/home/user/arturo-backdrop/moduluxe-designer', LIB='/home/user/backdrop-3d-library/models/';
const PORT=4181, OUT=process.argv[2]||'/home/user/demo/out';
fs.mkdirSync(OUT,{recursive:true});
(async()=>{
 const srv=spawn('npx',['vite','preview','--port',PORT,'--strictPort'],{cwd:REPO,stdio:'ignore'});
 await new Promise(r=>setTimeout(r,3500));
 const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 const page=await b.newPage({viewport:{width:1440,height:860}});
 page.on('console',m=>{if(/error|warn/i.test(m.type()))console.log('[console]',m.text().slice(0,200))});
 page.on('pageerror',e=>console.log('[pageerror]',e.message.slice(0,300)));
 await page.route(/\.glb(\?.*)?$/,r=>{const n=decodeURIComponent(r.request().url().split('?')[0].split('/').pop());
   const f=[LIB+'backdrops/Moduluxe/'+n,LIB+'backdrops/FireFlies/'+n].find(q=>fs.existsSync(q));
   f?r.fulfill({status:200,contentType:'model/gltf-binary',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(f)}):r.continue()});
 await page.route(/manifest-client\.json/,r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(LIB+'manifest-client.json')}));
 await page.goto(`http://localhost:${PORT}/moduluxe-designer/?q=0&test=1`,{waitUntil:'networkidle',timeout:60000}).catch(async e=>{console.log('goto',e.message.slice(0,100));});
 console.log(await page.url());

 await page.click('text=Start From Scratch'); await page.waitForTimeout(500); await page.click('text=20×10 ft'); await page.click('text=Start my design');
 await page.waitForFunction(()=>window.__moduluxe&&window.__moduluxe.eng(),null,{timeout:60000}); await page.waitForTimeout(1500);
 const COLS=4, ROWS=2, W=0.48;
 await page.evaluate(({COLS,ROWS,W})=>{
   const items=[];
   for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){const x=(c-(COLS-1)/2)*W;
     items.push({uid:`led_${r}_${c}`,kind:'model',x,z:0,rotY:0,color:'#ffffff',yOffset:r*W,parentUid:null,localOffset:null,pivotX:x,pivotZ:0,groupId:`arr_led_${r}`,groupIds:[],modelId:'single_led_panel',socketStates:{},toggleStates:{},catalogId:'single_led_panel'});}
   window.__moduluxe.setItems(items);
 },{COLS,ROWS,W});
 await page.waitForFunction(()=>window.__moduluxe.eng().gfx.graph().geo.size>0,null,{timeout:60000}).catch(e=>console.log('no geo',e.message.slice(0,80)));
 await page.waitForTimeout(2500);

 await page.evaluate(async({COLS,ROWS,W})=>{
   const m=window.__moduluxe, wait=(t)=>new Promise(r=>setTimeout(r,t));
   // master artwork
   const cw=COLS*480, ch=ROWS*480, cv=document.createElement('canvas'); cv.width=cw; cv.height=ch; const x=cv.getContext('2d');
   let g=x.createLinearGradient(0,0,cw,ch); g.addColorStop(0,'#0b1d51'); g.addColorStop(.5,'#7a1fa2'); g.addColorStop(1,'#ff6a3d'); x.fillStyle=g; x.fillRect(0,0,cw,ch);
   for(let i=0;i<14;i++){const rg=x.createRadialGradient(cw*(i%7)/6,ch*((i*3)%5)/4,0,cw*(i%7)/6,ch*((i*3)%5)/4,ch*.5);rg.addColorStop(0,`hsla(${i*27},95%,60%,.85)`);rg.addColorStop(1,'hsla(0,0%,0%,0)');x.fillStyle=rg;x.fillRect(0,0,cw,ch);}
   x.fillStyle='#fff'; x.font=`bold ${ch*.34}px sans-serif`; x.textAlign='center'; x.textBaseline='middle'; x.fillText('LED WALL',cw/2,ch*.42);
   x.font=`${ch*.12}px sans-serif`; x.fillText('Single LED Panel  ·  look demo',cw/2,ch*.72);
   x.strokeStyle='rgba(255,255,255,.9)'; x.lineWidth=8; x.strokeRect(20,20,cw-40,ch-40);
   const ids=[];
   for(let r=0;r<ROWS;r++){ // row r from the top
     const c=document.createElement('canvas'); c.width=cw; c.height=480; c.getContext('2d').drawImage(cv,0,r*480,cw,480,0,0,cw,480);
     ids.push(await m.gfx.registerImage({canvas:c,name:'row'+r,kind:'png'})); }
   for(let r=0;r<ROWS;r++){ const key=`led_${r}_0|front`; m.setItems(prev=>m.gfx.opEnsureRowSet(m.eng().gfx.graph(),prev,key)); }
   await wait(1500);
   for(let r=0;r<ROWS;r++){ const key=`led_${r}_0|front`, gr=m.eng().gfx.graph(), set=gr.setOfKey.get(key); if(!set){console.log('noset',key);continue;} const id=ids[ROWS-1-r]; m.setItems(prev=>m.gfx.opAssignImage(m.eng().gfx.graph(),prev,m.eng().gfx.graph().setOfKey.get(key),id)); await wait(400); }
 },{COLS,ROWS,W});
 await page.waitForTimeout(2500);
 console.log(await page.evaluate(()=>window.__moduluxe.eng().gfx.graph().sets.map(s=>s.keys.length+'/'+s.stripW.toFixed(2)).join(' ')));
 await page.evaluate(({W})=>{window.__moduluxe.eng().itemGroup.children.forEach(o=>{const u=o.userData&&o.userData.uid;if(u&&/^led_\d+_\d+$/.test(u))o.position.y=(+u.split('_')[1])*W;});},{W});
 console.log(await page.evaluate(()=>window.__moduluxe.eng().itemGroup.children.filter(c=>/^led_/.test(c.userData.uid||'')).map(c=>{let r=[];c.traverse(o=>{if(o.userData.isEmissivePlane&&o.userData.glowSide==='front')r.push(o.material.uniforms.uColor.value.toArray().map(x=>+x.toFixed(2)).join(','))});return c.userData.uid+':'+r.join('|')}).join('  ')));
 const shot=async(name,pos,tgt)=>{ const png=await page.evaluate(({pos,tgt})=>{const {camera,controls}=window.__moduluxe.eng().internals();camera.position.set(...pos);controls.target.set(...tgt);controls.update();return new Promise(r=>setTimeout(()=>r(window.__moduluxe.eng().captureFrame({scale:1.5})),600));},{pos,tgt}); fs.writeFileSync(OUT+'/'+name+'.png',Buffer.from(png.split(',')[1],'base64')); };
 const looks={F:{pitch:0.008,dot:0.40,glow:2.6,seam:0}};
 for(const [k,l] of Object.entries(looks)){
   await page.evaluate((l)=>window.__moduluxe.gfx.setLedLook(l),l);
   await shot(k+'-wide',[1.5,0.8,3.0],[0,0.48,0]);
   await shot(k+'-seam',[0.02,0.48,0.45],[0,0.48,0]);
   await shot(k+'-front',[0,0.55,2.6],[0,0.5,0]);
   await shot(k+'-close',[0.35,0.55,0.9],[0.1,0.5,0]);
 }
 await b.close(); srv.kill();
})();
