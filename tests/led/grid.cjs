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

 await page.evaluate(()=>{window.__moduluxe.setItems([{uid:'led_a',kind:'model',x:-0.7,z:0,rotY:0,color:'#ffffff',parentUid:null,localOffset:null,pivotX:-0.7,pivotZ:0,groupIds:[],modelId:'single_led_panel',socketStates:{},toggleStates:{},catalogId:'single_led_panel'}]);});
 await page.waitForTimeout(3500);
 await page.evaluate(()=>window.__moduluxe.eng().applyArray('led_a',4,0,3)); await page.waitForTimeout(2500);
 console.log('GRID',await page.evaluate(()=>window.__moduluxe.eng().itemGroup.children.filter(c=>/^led_a/.test(c.userData.uid||'')).map(c=>c.userData.uid.replace('led_a','')+'@'+c.position.x.toFixed(2)+','+c.position.y.toFixed(2)).join('  ')));
 await page.evaluate(async()=>{
   const m=window.__moduluxe; const cv=document.createElement('canvas'); cv.width=1920; cv.height=1440; const x=cv.getContext('2d');
   let g=x.createLinearGradient(0,0,1920,1440); g.addColorStop(0,'#0b1d51'); g.addColorStop(.5,'#7a1fa2'); g.addColorStop(1,'#ff6a3d'); x.fillStyle=g; x.fillRect(0,0,1920,1440);
   x.fillStyle='#fff'; x.font='bold 360px sans-serif'; x.textAlign='center'; x.textBaseline='middle'; x.fillText('LED',960,560); x.font='140px sans-serif'; x.fillText('4 x 3 repeat',960,1000);
   x.strokeStyle='#fff'; x.lineWidth=16; x.strokeRect(20,20,1880,1400);
   const id=await m.gfx.registerImage({canvas:cv,name:'grid',kind:'png'});
   const key='led_a|front'; m.setItems(prev=>m.gfx.opEnsureRowSet(m.eng().gfx.graph(),prev,key)); await new Promise(r=>setTimeout(r,1500));
   const set=m.eng().gfx.graph().setOfKey.get(key); console.log('set keys',set&&set.keys.length,'h',set&&set.h.toFixed(2),'strip',set&&set.stripW.toFixed(2));
   m.setItems(prev=>m.gfx.opAssignImage(m.eng().gfx.graph(),prev,m.eng().gfx.graph().setOfKey.get(key),id));
 }); await page.waitForTimeout(2500);
 const shot=async(name,pos,tgt)=>{ const png=await page.evaluate(({pos,tgt})=>{const {camera,controls}=window.__moduluxe.eng().internals();camera.position.set(...pos);controls.target.set(...tgt);controls.update();return new Promise(r=>setTimeout(()=>r(window.__moduluxe.eng().captureFrame({scale:1.5})),600));},{pos,tgt}); fs.writeFileSync(OUT+'/'+name+'.png',Buffer.from(png.split(',')[1],'base64')); };
 await shot('grid',[0.3,0.9,3.6],[0.3,0.72,0]);
 await b.close(); srv.kill();
})();
