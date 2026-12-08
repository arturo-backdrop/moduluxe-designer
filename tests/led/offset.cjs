const fs=require('fs'),{spawn}=require('child_process'),{chromium}=require('playwright');
const REPO='/home/user/arturo-backdrop/moduluxe-designer', LIB=process.env.LIB||'/home/user/backdrop-3d-library/models/';
const PORT=4183, OUT=process.argv[2]||'/home/user/demo/out_stack'; fs.mkdirSync(OUT,{recursive:true});
(async()=>{
 const srv=spawn('npx',['vite','preview','--port',PORT,'--strictPort'],{cwd:REPO,stdio:'ignore'}); await new Promise(r=>setTimeout(r,3500));
 const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 const page=await b.newPage({viewport:{width:1440,height:860}});
 page.on('pageerror',e=>console.log('[pageerror]',e.message.slice(0,300)));
 await page.route(/\.glb(\?.*)?$/,r=>{const n=decodeURIComponent(r.request().url().split('?')[0].split('/').pop());const f=[LIB+'backdrops/Moduluxe/'+n,LIB+'backdrops/FireFlies/'+n].find(q=>fs.existsSync(q));f?r.fulfill({status:200,contentType:'model/gltf-binary',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(f)}):r.continue()});
 await page.route(/manifest-client\.json/,r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(LIB+'manifest-client.json')}));
 await page.goto(`http://localhost:${PORT}/moduluxe-designer/?q=0&test=1`,{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
 await page.click('text=Start From Scratch'); await page.waitForTimeout(500); await page.click('text=20×10 ft'); await page.click('text=Start my design');
 await page.waitForFunction(()=>window.__moduluxe&&window.__moduluxe.eng(),null,{timeout:60000}); await page.waitForTimeout(1500);
 const mk=(uid,x,z,m)=>({uid,kind:'model',x,z,rotY:0,color:'#ffffff',parentUid:null,localOffset:null,pivotX:x,pivotZ:z,groupIds:[],modelId:m,socketStates:{},toggleStates:{},catalogId:m});
 const ROT=parseFloat(process.env.ROT||'0'), LROT=parseFloat(process.env.LROT||'0');
 const items=[{...mk('P1',0,0,'full_panel'),rotY:ROT},{...mk('L1',1.6,1.4,'single_led_panel'),rotY:LROT}];
 await page.evaluate((its)=>window.__moduluxe.setItems(its),items);
 await page.waitForTimeout(4000);
 await page.evaluate(()=>{const {camera,controls}=window.__moduluxe.eng().internals();camera.position.set(0.6,2.2,5.2);controls.target.set(0.6,0.5,0.5);controls.update();}); await page.waitForTimeout(600);
 const pos=async()=>page.evaluate(()=>{const {THREE}=window.__moduluxe.eng().internals();return window.__moduluxe.eng().itemGroup.children.filter(c=>/^(P|L)\d/.test(c.userData.uid||'')).map(c=>{const b=new THREE.Box3();c.updateWorldMatrix(true,true);c.traverse(o=>{if(o.isMesh&&!o.userData.isMeta&&!o.userData.isEmissivePlane)b.expandByObject(o)});const f=v=>v.toFixed(3);return c.userData.uid+' pos('+f(c.position.x)+','+f(c.position.y)+','+f(c.position.z)+') rot '+f(c.rotation.y)+' box x['+f(b.min.x)+','+f(b.max.x)+'] y['+f(b.min.y)+','+f(b.max.y)+'] z['+f(b.min.z)+','+f(b.max.z)+']'}).join('\n')});
 async function drag(uid,tx,tz){
   const pts=await page.evaluate(({uid,tx,tz})=>{const {camera,THREE}=window.__moduluxe.eng().internals();const it=window.__moduluxe.eng().itemGroup.children.find(c=>c.userData.uid===uid);const cv=document.querySelector('canvas[data-design-canvas]').getBoundingClientRect();
     const scr=(v)=>{const p=v.clone().project(camera);return [(p.x+1)/2*cv.width+cv.left,(-p.y+1)/2*cv.height+cv.top];};
     const floorHit=(sx,sy)=>{const nx=(sx-cv.left)/cv.width*2-1,ny=-((sy-cv.top)/cv.height*2-1);const o=new THREE.Vector3(nx,ny,0.5).unproject(camera);const d=o.sub(camera.position).normalize();const t=-camera.position.y/d.y;return camera.position.clone().addScaledVector(d,t);};
     const start=scr(new THREE.Vector3(it.position.x,it.position.y+0.24,it.position.z+0.03));const H0=floorHit(...start);
     const wantHit=new THREE.Vector3(tx-it.position.x+H0.x,0,tz-it.position.z+H0.z);const end=scr(wantHit);return {start,end};},{uid,tx,tz});
   await page.mouse.move(...pts.start); await page.mouse.down(); await page.mouse.move((pts.start[0]+pts.end[0])/2,(pts.start[1]+pts.end[1])/2,{steps:4}); await page.mouse.move(...pts.end,{steps:6}); await page.waitForTimeout(150); if(process.env.DBG) console.log("BEFORE UP",await pos()); await page.mouse.up(); await page.waitForTimeout(500);
 }
 if(process.env.ROWS) {await page.evaluate((n)=>window.__moduluxe.eng().applyArray('L1',2,0,n),+process.env.ROWS); await page.waitForTimeout(2000);}
 console.log('ROT',ROT,'LROT',LROT); console.log(await pos());
 await drag('L1',+(process.env.TX||0.7),+(process.env.TZ||0.25)); console.log('after drag in front of feet:'); console.log(await pos());
 await page.evaluate(()=>{window.__moduluxe.eng().captureFrame}); 
 await page.screenshot({path:OUT+'/s.png'});
 const png=await page.evaluate(()=>window.__moduluxe.eng().captureFrame({scale:1.2})); fs.writeFileSync(OUT+'/cap.png',Buffer.from(png.split(',')[1],'base64'));
 await b.close(); srv.kill();
})();
