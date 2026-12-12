import { drawStencil, focusMark, grain, line, makeStencil, sweepDial } from './orderStencils'
import { fieldLayout } from './orderFieldLayout'

type Pen = CanvasRenderingContext2D
const sin = Math.sin, cos = Math.cos
const sheets = [makeStencil(148,86,.8), makeStencil(201,105,4.3), makeStencil(91,53,1.2)]
const lanes = Array.from({length:35},(_,i) => {
  const p = new Path2D(), y = (i-16)*3.6
  p.moveTo(-520,y+160+24*sin(i*.41));p.bezierCurveTo(-350,y+175,-320,y+203*sin(i*.095),-207,y+78)
  p.bezierCurveTo(-148,y+54+sin(i*.5)*6,-86,y+56,8,y-6);p.lineTo(93,y-32);p.bezierCurveTo(244,y-64,260,y-142,474,y-159-i*1.2);return p
})
const spans=Array.from({length:74},(_,i)=>({x:grain(i+325), y:grain(i+512), v:grain(i+39),d:grain(i+90)}))
function registration(g:Pen,x:number,y:number,w:number,t:number,flip=1) {
  g.save();g.translate(x,y);g.scale(flip,1);const n=Math.floor(t*4)
  line(g,'#8da9a431',0,0,w,0);line(g,'#b9d3ca91',0,0,w*.18,0);line(g,'#bbded2a6',0,-4,0,3)
  for(let i=0;i<15;i++) {const q=(i+.5)*w/16;g.fillStyle=(i+n)%13<3?'#bbe2d9':'#728b8466';g.fillRect(q,4,Math.max(1,w/63),i%4===0?6:2)}
  g.restore()
}
function chart(g:Pen,x:number,y:number,len:number,amp:number,t:number) {
  g.save();g.translate(x,y);const v=t*1.8
  for(let j=0;j<2;j++) {
    g.strokeStyle=j?'#92d2c5bc':'#a3cabe47';g.lineWidth=j?1.25:.9;g.beginPath()
    for(let i=0;i<=94;i++){const u=i/94,env=.18+.82*sin(u*Math.PI)**2
      const h=env*amp*(.57*sin(17*u+v*.6+j)+.28*sin(52*u-v+j*.51)+.15*sin(111*u+v*1.3));if(i)g.lineTo(u*len,h);else g.moveTo(0,h)}g.stroke()
  }
  line(g,'#a4d6c73c',0,amp+5,len,amp+5);for(let i=0;i<18;i++){if(i%3===0)line(g,'#bad9cf7f',len*i/18,amp+5,len*i/18,amp+9)}
  g.restore()
}
function bitstream(g:Pen,x:number,y:number,t:number,compact:boolean){
  g.save();g.translate(x,y);g.font='8px Consolas,monospace';const tick=Math.floor(t*4)
  for(let r=0;r<(compact?3:6);r++){
    const row=tick+r*11, code=((row*1973+43)%65536).toString(16).padStart(4,'0').toUpperCase();g.fillStyle=r===2?'#9cc6bb':'#8fa9a48a';g.fillText(code,0,r*8)
    for(let j=0;j<9;j++){const b=grain(j+row);g.fillStyle=b>.75?'#95c7ba99':'#7eaaa438';g.fillRect(28+j*4,r*8-4,b>.6?2.6:1,3)}
  } g.restore()
}
/** A comb walks the incoming irregular traces into a registered stack, then lets them spread again. */
function comb(g:Pen,t:number) {
  g.save();g.rotate(-.27);g.transform(1,.08,-.31,.84,0,0)
  const lock=(1+cos(t*.81))*.5
  for(let i=0;i<20;i++){
    const phase=i*.71+t*1.5, x=-150+i*13.1+(1-lock)*sin(phase)*3.7, y=-119+(1-lock)*sin(phase)*13
    const h=18+grain(i+8)*31;g.fillStyle=i%5===1?'#b3dfcfba':'#809f9692';g.fillRect(x,y,i%5===1?3:1.3,h)
    line(g,'#b9d2c84a',x,y+h+5,x,y+h+16,.75)
  }
  line(g,'#b0d4c98f',-165,-123,111,-123);const needle=-160+(t*.21%1)*274
  line(g,'#e1fff1',needle,-129,needle,-118,2);g.restore()
}
function phaseStack(g:Pen,t:number,approach:number) {
  // One oblique cut has three deposits of ink, each on its own registration plane.
  const drift=sin(t*.65), align=(1+cos(t*.81))*.5
  for(let i=0;i<lanes.length;i++){
    g.strokeStyle=i%9===0?'#b2dfd185':i%5===0?'#86b7ab61':'#7aab9c2f';g.lineWidth=i%9===0?1.12:.72;g.stroke(lanes[i])
    if(i%5===1){g.save();g.setLineDash([5,4,2,101+12*i]);g.lineDashOffset=-t*(18+i*.52)-i*42;g.strokeStyle=i===11?'#cd8494c4':'#cdf4dfb0';g.lineWidth=1.5;g.stroke(lanes[i]);g.restore()}
  }
  // A narrow rose offset indicates the mis-registered edge, never a red surface wash.
  g.save();g.translate(-67-5*drift,74+5*drift);g.rotate(-.34);g.transform(1,.02,.29,.58,0,0);drawStencil(g,sheets[0],t,.7);line(g,'#c57488cd',-133,86,54,86,1.3);g.restore()
  g.save();g.translate(98+(1-align)*15,-87-(1-align)*9);g.rotate(-.185);g.transform(1,.03,-.29,.66,0,0);drawStencil(g,sheets[2],t,.8);g.restore()
  g.save();g.translate(-16,-9);g.rotate(-.27);g.transform(1,.08,-.31,.84,0,0)
  // Cut-away backing beneath the main mask. Open space stays visible through the registration gaps.
  for(let i=5;i>0;i--){const d=i*(4.3+2.4*(1-align));g.save();g.translate(d*.24,d);g.lineWidth=i===4?2.5:.9;g.strokeStyle=i===4?'#88b5a67a':'#47625e93';g.stroke(sheets[1].body);g.restore()}
  g.restore();comb(g,t)
  // The knot at (0,0) is the actual optical axis for the transition, at every viewport width.
  g.save();g.rotate(-.27);g.transform(1,.08,-.31,.84,0,0);drawStencil(g,sheets[1],t,1,true);g.restore();focusMark(g,t,approach)
  g.save();g.translate(177,50);g.rotate(-.27);registration(g,0,0,73,t);g.restore()
  line(g,'#abdace70',-169,112,-184,129);line(g,'#adc9c074',-184,129,-242,129)
  for(let i=0;i<10;i++){
    const u=(i/10+t*.072)%1;g.fillStyle=i%3===0?'#c9edd9c9':'#8ebbb56e';g.fillRect(-230+110*u,142+3*sin(i+t),1.7+i%3,1.3)
  }
}
export function fieldBackdrop(width:number,height:number,dpr:number) {
  const back=document.createElement('canvas');back.width=Math.ceil(width*dpr);back.height=Math.ceil(height*dpr)
  const g=back.getContext('2d')!;g.scale(dpr,dpr);g.fillStyle='#10191c';g.fillRect(0,0,width,height)
  const f=fieldLayout(width,height),rad=Math.max(width*.55,height*.63)
  const shade=g.createRadialGradient(f.x,f.y,0,f.x,f.y,rad);shade.addColorStop(0,'#3d5551');shade.addColorStop(.36,'#293d3c');shade.addColorStop(.73,'#1b2b2b');shade.addColorStop(1,'#121c1e');g.fillStyle=shade;g.fillRect(0,0,width,height)
  const step=Math.max(21,Math.min(32,Math.round(width/55)));g.fillStyle='#a9cac01d';for(let y=14;y<height;y+=step)for(let x=8;x<width;x+=step) if((x+y)%7!==0) g.fillRect(x,y,.9,.9)
  for(let i=0;i<30;i++){const x=grain(i+352)*width,y=grain(i+114)*height;line(g,'#aac4ba2e',x-3,y,x+3,y,.7);line(g,'#aac4ba26',x,y-3,x,y+3,.7)}
  // Textile-like dither, fixed per size instead of randomized noise flickering on each frame.
  const sw=64,tile=document.createElement('canvas');tile.width=tile.height=sw;const p=tile.getContext('2d')!,bits=p.createImageData(sw,sw)
  for(let k=0;k<sw*sw;k++){bits.data[k*4]=bits.data[k*4+1]=bits.data[k*4+2]=grain(k)>.52?183:0;bits.data[k*4+3]=Math.floor(grain(k+583)*10)}p.putImageData(bits,0,0);g.fillStyle=g.createPattern(tile,'repeat')!;g.fillRect(0,0,width,height)
  return back
}
/** The dense vector composition. Authored into a plate that is reused for a few frames. */
export function paintOrderFieldArt(g:Pen,back:HTMLCanvasElement,w:number,h:number,dpr:number,t:number) {
  const f=fieldLayout(w,h)
  g.setTransform(dpr,0,0,dpr,0,0);g.drawImage(back,0,0,w,h)
  g.save();g.translate(f.x,f.y);g.scale(f.scale,f.scale)
  const spread=f.portrait?.79:1
  g.save();g.translate(-197*spread,-178);g.rotate(-.16);g.scale(.57,.50);drawStencil(g,sheets[0],t,.60);g.restore()
  g.save();g.translate(240*spread,151);g.rotate(.1);g.scale(.34,.32);drawStencil(g,sheets[1],t,.51);g.restore()
  // Peripheral radar and halo sit off-axis. Neither circles the title or the principal chart.
  sweepDial(g,170*spread,-162,39,t);g.save();g.translate(-128*spread,179);g.rotate(-.19);g.scale(1,.26)
  for(let i=0;i<3;i++){const a=.21*t+i*2;g.strokeStyle=i===0?'#b8e8dba6':'#87baac62';g.lineWidth=1.5;g.beginPath();g.arc(0,0,48+5*i,a,a+2.8);g.stroke()}g.restore()
  phaseStack(g,t,0)
  chart(g,-22,204,154,13,t);bitstream(g,f.portrait?-245:231,f.portrait?-97:-55,t,f.portrait);registration(g,-215,236,72,t);g.restore()
  if(!f.portrait){registration(g,w*.112,h*.757,Math.min(138,w*.104),t);g.save();g.fillStyle='#9bb0a78c';g.font='9px Consolas,monospace';g.fillText('τ   /   16',w*.112,h*.757-8);g.restore()}
}

/** Dust and telemetry streaks keep moving between plate rebuilds. */
export function paintOrderSpans(g:Pen,w:number,h:number,dpr:number,t:number) {
  g.setTransform(dpr,0,0,dpr,0,0)
  for(let i=0;i<spans.length;i++) {const q=spans[i],x=((q.x+t*(.002+q.v*.003))%1)*w,y=q.y*h+sin(t*.39+i)*7
    g.fillStyle=q.d>.8?'#bde3d19c':'#a5c7c064';g.fillRect(x,y,q.d>.8?2.15:1.2,1.1);if(q.v>.91)line(g,'#a3c4b646',x-7,y,x-2,y,.8)}
}
