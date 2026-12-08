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
 await page.evaluate(()=>{window.__moduluxe.setItems([{uid:'led_a',kind:'model',x:-0.5,z:0,rotY:0,color:'#ffffff',yOffset:0,parentUid:null,localOffset:null,pivotX:-0.5,pivotZ:0,groupIds:[],modelId:'single_led_panel',socketStates:{},toggleStates:{},catalogId:'single_led_panel'}]);});
 await page.waitForTimeout(3500);
 await page.evaluate(()=>window.__moduluxe.eng().applyArray('led_a',3,0)); await page.waitForTimeout(1500);
 console.log('XS',await page.evaluate(()=>window.__moduluxe.eng().itemGroup.children.filter(c=>/^led_a/.test(c.userData.uid||'')).map(c=>c.userData.uid+'@'+c.position.x.toFixed(4)).join('  ')));
 await b.close(); srv.kill();
})();
