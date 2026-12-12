import assert from 'node:assert/strict';
import {launchBrowser} from './browser.mjs';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import {mkdirSync} from 'node:fs';
const version=process.argv[2]||'T11.9.24', out=resolve('../协作/回执',version+'-运镜'), url=pathToFileURL(resolve('dist/T11','存序无终-'+version+'.html')).href;
mkdirSync(out,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const scaleOf=el=>{const m=getComputedStyle(el).transform.match(/matrix\(([^)]+)\)/);return m?Number(m[1].split(',')[0]):1};
const b=await launchBrowser(),p=await b.newPage();await p.setViewport({width:1440,height:900});
const errs=[];p.on('pageerror',e=>errs.push(String(e)));
await p.goto(url);await p.waitForSelector('.launch-key',{visible:true});await sleep(700);

// 1) 首页 → 选关：位图放大 + 标题淡出 + 波面升起（不能是黑屏）
const bright=()=>p.evaluate(()=>{const c=document.querySelector('.order-field');if(!c)return 0;const g=c.getContext('2d');const d=g.getImageData(Math.round(c.width*.3),Math.round(c.height*.25),32,32).data;let s=0;for(let i=0;i<d.length;i+=4)s+=d[i]+d[i+1]+d[i+2];return +(s/(d.length/4)/3).toFixed(1)});
await p.click('.order-key.is-primary');
await sleep(260);
const midBright=await bright();
await p.screenshot({path:resolve(out,`首页推进-${version}.png`)});
await p.waitForSelector('[data-passage]',{hidden:true,timeout:9000});
await p.waitForSelector('.wave-station',{visible:true});
assert(midBright>6,`运镜中画面应仍有内容，实测亮度 ${midBright}`);
console.log('PASS 首页推进', JSON.stringify({midBright}));

// 2) 打开简报：不推镜
await p.waitForFunction(()=>document.querySelector('.survey-pin')?.style.transform.includes('translate3d'));
await p.click('.survey-pin[data-state=front]');
await sleep(180);
const opened=await p.evaluate(()=>({launch:document.querySelector('.flight-deck').dataset.launch!==undefined,detail:!!document.querySelector('.oc-detail')}));
assert.equal(opened.launch,false,'打开简报不应推镜');assert.equal(opened.detail,true,'简报应立即出现');

// 3) 点开始：收板 → 地图放大淡出 + 屏幕略暗 → 关卡 UI 淡入
await p.click('.sh-detail .sh-btn-primary');
await sleep(230);
const moving=await p.evaluate(()=>{const t=document.querySelector('.tide-field'),w=document.querySelector('.wave-station'),d=document.querySelector('.flight-deck'),v=document.querySelector('.scene-veil');
  return {launch:d.dataset.launch!==undefined,scale:t?+(getComputedStyle(t).transform.match(/matrix\(([^)]+)\)/)?.[1].split(',')[0]||1):1,
    wave:w?+getComputedStyle(w).opacity:1,veil:v?+getComputedStyle(v).opacity:0,detail:!!document.querySelector('.oc-detail'),origin:t?getComputedStyle(t).transformOrigin:null}});
await p.screenshot({path:resolve(out,`进关推进-${version}.png`)});
assert.equal(moving.launch,true,'进关应进入放大');
assert.equal(moving.detail,false,'放大开始时简报应已收起');
assert(moving.scale>1.05,`地图应被放大：${moving.scale}`);
assert(moving.wave<0.85,`选关 UI 应淡出：${moving.wave}`);
assert(moving.veil>0.2,`屏幕应略暗：${moving.veil}`);
await p.waitForSelector('.game-canvas',{visible:true,timeout:9000});
await sleep(420);
const entered=await p.evaluate(()=>({veil:+getComputedStyle(document.querySelector('.scene-veil')).opacity,anim:getComputedStyle(document.querySelector('.game-root')).animationName}));
assert(entered.veil<0.12,`进关后暗幕应散开：${entered.veil}`);
console.log('PASS 进关运镜', JSON.stringify({scale:+moving.scale.toFixed(2),wave:moving.wave,veil:moving.veil,entered}));
await p.screenshot({path:resolve(out,`进关完成-${version}.png`)});

// 4) 退出关卡：UI 淡出 → 选关从同一点缩小淡入
await p.keyboard.press('Escape');
await p.waitForSelector('.g-pause',{visible:true});await sleep(200);
const exitBtn=await p.evaluateHandle(()=>[...document.querySelectorAll('.g-pause-btn')].find(b=>/退出|返回|选关/.test(b.textContent||'')));
await p.evaluate(()=>{window.__veilMax=0;window.__vt=setInterval(()=>{const e=document.querySelector('.scene-veil');if(e)window.__veilMax=Math.max(window.__veilMax,+getComputedStyle(e).opacity)},30)});
await exitBtn.asElement().click();
await p.waitForSelector('.wave-station',{visible:true,timeout:9000});
const veilMax=await p.evaluate(()=>{clearInterval(window.__vt);return window.__veilMax});
assert(veilMax>0.3,`退出时应先压暗：${veilMax}`);
await sleep(140);
const back=await p.evaluate(()=>{const t=document.querySelector('.tide-field'),w=document.querySelector('.wave-station'),d=document.querySelector('.flight-deck');
  return {arrive:d.dataset.arrive!==undefined,scale:t?+(getComputedStyle(t).transform.match(/matrix\(([^)]+)\)/)?.[1].split(',')[0]||1):1,wave:w?+getComputedStyle(w).opacity:1,veil:+getComputedStyle(document.querySelector('.scene-veil')).opacity}});
await p.screenshot({path:resolve(out,`出关推进-${version}.png`)});
assert.equal(back.arrive,true,'回选关应进入缩小');
assert(back.scale>1.05,`选关应从放大状态开始：${back.scale}`);
await sleep(1000);
const settled=await p.evaluate(()=>({scale:+(getComputedStyle(document.querySelector('.tide-field')).transform.match(/matrix\(([^)]+)\)/)?.[1].split(',')[0]||1),pins:document.querySelectorAll('.survey-pin').length,veil:+getComputedStyle(document.querySelector('.scene-veil')).opacity}));
assert(Math.abs(settled.scale-1)<0.05,`应回到整页：${settled.scale}`);
assert(settled.pins>0);
console.log('PASS 出关运镜', JSON.stringify({veilMax,back:{scale:+back.scale.toFixed(2),wave:back.wave},settled}));
assert.deepEqual(errs,[]);
await b.close();
