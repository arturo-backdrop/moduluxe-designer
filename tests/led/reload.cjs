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
 const items=[{...mk('L1',0,0,'single_led_panel'),count:1,rows:5,arrayGap:0,groupId:'arr_L1'},
   ...[[1,0],[0,1],[1,1],[0,2],[1,2],[0,3],[1,3],[0,4],[1,4]].map(([i,r])=>({...mk(r===0?'L1_arr_'+i:'L1_arr_'+i+'_r'+r,0.48*i,0,'single_led_panel'),count:1,isArrayClone:true,arrayParent:'L1',groupId:'arr_L1',...(r>0?{y:0.48*r,arrayRow:r}:{})}))];
 await page.evaluate((its)=>window.__moduluxe.setItems(its),items);
 await page.waitForTimeout(+(process.env.WAIT||6000));
 const out=await page.evaluate(()=>window.__moduluxe.eng().itemGroup.children.filter(c=>/^L1/.test(c.userData.uid)).map(c=>[c.userData.uid,+c.position.x.toFixed(3),+c.position.y.toFixed(3),+c.scale.x.toFixed(2)]));
 console.log(JSON.stringify(out));
 await page.evaluate(()=>{window.__moduluxe.eng().captureFrame}); 
 await page.screenshot({path:OUT+'/s.png'});
 const png=await page.evaluate(()=>window.__moduluxe.eng().captureFrame({scale:1.2})); fs.writeFileSync(OUT+'/cap.png',Buffer.from(png.split(',')[1],'base64'));
 await b.close(); srv.kill();
})();
