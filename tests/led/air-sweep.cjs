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
 const MODELS=(process.env.MODELS||'corner_connector,counter_connector,woodline_archway,header_quarter_panel,half_panel_canopy,door_half_panel,storage_half,counter_small,full_panel_half_height,header_square,3_5ft_lightbox,shelves_module_m').split(',');
 const N=+(process.env.N||5); let bad=0,total=0, lifted=0, cnt=0;
 async function drag(uid,tx,tz){
   const pts=await page.evaluate(({uid,tx,tz})=>{const {camera,THREE}=window.__moduluxe.eng().internals();const it=window.__moduluxe.eng().itemGroup.children.find(c=>c.userData.uid===uid);const cv=document.querySelector('canvas[data-design-canvas]').getBoundingClientRect();
     const scr=(v)=>{const p=v.clone().project(camera);return [(p.x+1)/2*cv.width+cv.left,(-p.y+1)/2*cv.height+cv.top];};
     const floorHit=(sx,sy)=>{const nx=(sx-cv.left)/cv.width*2-1,ny=-((sy-cv.top)/cv.height*2-1);const o=new THREE.Vector3(nx,ny,0.5).unproject(camera);const d=o.sub(camera.position).normalize();const t=-camera.position.y/d.y;return camera.position.clone().addScaledVector(d,t);};
     const start=scr(new THREE.Vector3(it.position.x,it.position.y+0.24,it.position.z+0.03));const H0=floorHit(...start);
     const wantHit=new THREE.Vector3(tx-it.position.x+H0.x,0,tz-it.position.z+H0.z);const end=scr(wantHit);return {start,end};},{uid,tx,tz});
   await page.mouse.move(...pts.start); await page.mouse.down(); await page.mouse.move((pts.start[0]+pts.end[0])/2,(pts.start[1]+pts.end[1])/2,{steps:4}); await page.mouse.move(...pts.end,{steps:6}); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(300);
 }
 const check=(lid)=>page.evaluate((lid)=>{const {THREE}=window.__moduluxe.eng().internals();const g=window.__moduluxe.eng().itemGroup;const L=g.children.find(c=>c.userData.uid===lid);
   const meshes=[];g.children.forEach(c=>{if(/^L/.test(c.userData.uid))return;c.traverse(m=>{if(m.isMesh&&m.visible&&!m.userData.isMeta&&!m.userData.isEmissivePlane)meshes.push(m)})});
   const rc=new THREE.Raycaster(new THREE.Vector3(L.position.x,L.position.y+0.02,L.position.z),new THREE.Vector3(0,-1,0));const h=rc.intersectObjects(meshes,false);
   return {y:L.position.y,x:L.position.x,z:L.position.z,d:h.length?h[0].distance-0.02:null};},lid);
 for(const M of MODELS){
   for(let i=0;i<N;i++){
     const rot=[0,0.6,1.2,2.4,Math.PI/2][i%5];
     await page.evaluate((its)=>window.__moduluxe.setItems(its),[{...mk('P'+(++cnt),0,0,M),rotY:rot},{...mk('L'+cnt,1.8,1.4,'single_led_panel'),rotY:0}]);
     await page.waitForTimeout(1800);
     await page.evaluate(()=>{const {camera,controls}=window.__moduluxe.eng().internals();camera.position.set(0.6,2.2,5.2);controls.target.set(0.6,0.5,0.5);controls.update();}); await page.waitForTimeout(300);
     const tx=(Math.random()-0.5)*1.6, tz=(Math.random()-0.5)*1.2;
     await drag('L'+cnt,tx,tz); const r=await check('L'+cnt); total++;
     if(r.y>0.02) lifted++;
     if(r.y>0.02 && (r.d===null||r.d>0.06)){bad++;console.log('AIR',M,'rot',rot.toFixed(2),'target',tx.toFixed(2),tz.toFixed(2),JSON.stringify(r));}
   }
 }
 console.log('TOTAL',total,'lifted',lifted,'AIR',bad);
 await page.evaluate(()=>{window.__moduluxe.eng().captureFrame}); 
 await page.screenshot({path:OUT+'/s.png'});
 const png=await page.evaluate(()=>window.__moduluxe.eng().captureFrame({scale:1.2})); fs.writeFileSync(OUT+'/cap.png',Buffer.from(png.split(',')[1],'base64'));
 await b.close(); srv.kill();
})();
