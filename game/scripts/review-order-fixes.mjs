import assert from 'node:assert/strict';
import {launchBrowser} from './browser.mjs';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import {mkdirSync} from 'node:fs';
const version=process.argv[2]||'T11.9.20', out=resolve('../协作/回执',version+'-修整'), url=pathToFileURL(resolve('dist/T11','存序无终-'+version+'.html')).href;mkdirSync(out,{recursive:true});
const b=await launchBrowser(), p=await b.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));const sleep=ms=>new Promise(r=>setTimeout(r,ms));const visible=s=>p.waitForSelector(s,{visible:true});
const rects=sel=>p.$$eval(sel,els=>els.map(e=>{const r=e.getBoundingClientRect();return {c:String(e.className),x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom,rr:r.right}}));
try{for(const [w,h,mode] of [[1440,900,'no-preference'],[390,844,'reduce']]){
 await p.setViewport({width:w,height:h});await p.emulateMediaFeatures([{name:'prefers-reduced-motion',value:mode}]);await p.goto(url);await visible('.launch-key');
 await p.click('.order-key.is-primary');await p.waitForSelector('[data-passage]',{hidden:true,timeout:8000});await visible('.wave-station');
 await p.waitForFunction(()=>document.querySelector('.survey-pin')?.style.transform.includes('translate3d'));
 await p.screenshot({path:resolve(out,`选关-${w}.png`)});
 if(mode==='no-preference'){
   const probe=()=>p.evaluate(()=>{const c=document.querySelector('.tide-field'),g=c.getContext('2d'),tiles=[];
     for(const [fx,fy] of [[.08,.62],[.12,.78],[.5,.86],[.86,.5]]){
       const d=g.getImageData(Math.round(c.width*fx),Math.round(c.height*fy),96,96).data,s=[];
       for(let y=0;y<24;y++)for(let x=0;x<24;x++){const i=((y*4)*96+x*4)*4;s.push(d[i+1])}tiles.push(s)}
     return tiles});
   const a=await probe();await sleep(620);const b2=await probe();
   const moved=a.map((tile,i)=>tile.reduce((n,v,k)=>n+(Math.abs(v-b2[i][k])>8?1:0),0));
   assert(Math.max(...moved)>=8,'波面线条应随时间流动：'+JSON.stringify(moved));
   const band=await p.$$eval('.survey-pin',els=>els.filter(e=>e.dataset.state==='front').length);assert.equal(band>0,true);
   console.log('FLOW',JSON.stringify(moved));
 }
 const pin='.survey-pin[data-state=front]';await p.click(pin);await visible('.sh-detail');
 const detail=await p.evaluate(()=>({terrain:!!document.querySelector('.oc-terrain'),text:document.querySelector('.sh-modal-body')?.textContent||''}));
 assert.equal(detail.terrain,false,'开局地形模块应已删除');assert.equal(detail.text.includes('开局地形'),false);
 await p.screenshot({path:resolve(out,`简报-${w}.png`)});
 await p.click('.sh-detail .sh-btn-primary');await visible('.game-canvas');await sleep(500);
 await p.keyboard.press('Escape');await visible('.g-pause');await sleep(260);
 const pause=await p.evaluate(()=>{const t=document.querySelector('.g-pause-title').getBoundingClientRect(),head=document.querySelector('.g-pause-head').getBoundingClientRect(),panel=document.querySelector('.g-pause-panel').getBoundingClientRect();
  const btns=[...document.querySelectorAll('.g-pause-btn')].map(e=>{const r=e.getBoundingClientRect();return {top:r.top,left:r.left,right:r.right,bottom:r.bottom}});
  const hit=(r)=>!(r.right<t.left||r.left>t.right||r.bottom<t.top||r.top>t.bottom);
  return {panelW:panel.width,titleH:t.height,headH:head.height,gap:Math.min(...btns.map(b=>b.top))-t.bottom,overlap:btns.some(hit),inside:t.top>=head.top-.5&&t.bottom<=head.bottom+.5,outline:getComputedStyle(document.querySelector('.g-pause-panel')).outlineStyle}});
 assert.equal(pause.overlap,false,JSON.stringify(pause));assert.equal(pause.inside,true,JSON.stringify(pause));assert(pause.gap>6,JSON.stringify(pause));assert(pause.panelW>=400||w<500,JSON.stringify(pause));assert.equal(pause.outline,'none');
 await p.screenshot({path:resolve(out,`暂停-${w}.png`)});
 console.log('PASS',w,h,mode,JSON.stringify(pause));
}
assert.deepEqual(errors,[]);
}finally{await b.close()}
