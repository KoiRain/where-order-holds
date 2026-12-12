/** Invented registration masks. No terrain sampling, level IDs, or playable positions. */
type Pen = CanvasRenderingContext2D
const TAU = 2 * Math.PI
const sin = Math.sin, cos = Math.cos
export function grain(n: number) { const k = sin(n * 43.51 + 5.2) * 13973.73; return k - Math.floor(k) }
export function line(g: Pen, ink: string | CanvasGradient, x: number, y: number, xx: number, yy: number, w = 1) {
  g.beginPath(); g.moveTo(x,y); g.lineTo(xx,yy); g.strokeStyle=ink; g.lineWidth=w; g.stroke()
}
function echo(g: Pen,x:number,y:number,r:number,ink:string) {
  g.strokeStyle=ink; g.lineWidth=1; g.beginPath(); g.moveTo(x-r,y); g.lineTo(x,y-r); g.lineTo(x+r,y); g.lineTo(x,y+r); g.closePath(); g.stroke()
}
function mask(w:number,h:number,seed:number) {
  const p=new Path2D(), cut=12+grain(seed)*37
  p.moveTo(-w,-h+cut);p.lineTo(-w+cut,-h);p.lineTo(w*.35,-h);p.lineTo(w*.35+7,-h+5);p.lineTo(w-18,-h+5);p.lineTo(w,-h+23);p.lineTo(w,h*.33);p.lineTo(w-16,h*.33+8);p.lineTo(w-16,h-8);p.lineTo(w-30,h);p.lineTo(-w*.2,h);p.lineTo(-w*.2-7,h-5);p.lineTo(-w,h-5);p.closePath();return p
}
// Paths are built once. Individual open curves disappear into cuts instead of closing into a readable region.
function engraving(w:number,h:number,seed:number) {
  const cuts=[new Path2D(),new Path2D(),new Path2D()]
  for(let i=0;i<30;i++) {
    const y=(i/29-.5)*h*2.15, u=grain(i+seed), bias=sin(i*.22+seed)*14
    for(let j=0;j<3;j++) {
      const start= [-1.06,-.24,.49][j]*w + u*11, end=[-.37,.31,1.06][j]*w+sin(i*.09+seed)*15
      const p=cuts[(i+2*j)%7===0?2:i%3===0?1:0]
      for(let k=0;k<=28;k++) {
        const x=start+(end-start)*k/28, z=x/w
        const v=y+sin(z*4.5+.7*sin(i*.18)+seed)*12 + 22*sin(z*2.9+i*.061+seed*.8) + bias*cos(z*4+seed) + 11*Math.atan(6*(z+.46-i*.015))
        if(k===0)p.moveTo(x,v);else p.lineTo(x,v)
      }
    }
  }
  return cuts
}
export type Stencil = ReturnType<typeof makeStencil>
export function makeStencil(w:number,h:number,seed:number) {
  const route=new Path2D();route.moveTo(-w+12,h*.38);route.lineTo(-w*.54,h*.38);route.lineTo(-w*.31,0);route.lineTo(0,0);route.lineTo(w*.13,-h*.34);route.lineTo(w*.67,-h*.34);route.lineTo(w*.86,-h*.65)
  return {w,h,seed,body:mask(w,h,seed),cuts:engraving(w,h,seed),route}
}
export function drawStencil(g:Pen,s:Stencil,t:number,strength:number,principal=false) {
  g.save();g.globalAlpha*=strength
  const {w,h,seed,body,route,cuts}=s
  const wash=g.createLinearGradient(-w,-h,w,h);wash.addColorStop(0,'#63908c42');wash.addColorStop(.38,'#36545770');wash.addColorStop(.72,'#24444686');wash.addColorStop(1,'#86b8ad2e')
  g.fillStyle=wash;g.fill(body)
  g.lineWidth=.8;g.strokeStyle='#92c4b975';g.stroke(body)
  g.save();g.clip(body)
  g.strokeStyle='#bce6d923';g.lineWidth=.8;g.stroke(cuts[0]);g.strokeStyle='#afebe456';g.stroke(cuts[1]);g.strokeStyle='#b4ebe0a6';g.lineWidth=1.18;g.stroke(cuts[2]);
  // Incomplete nested rectangles and contacts do not encode destinations.
  for(let i=0;i<8;i++) {
    const x=(grain(seed+17*i)-.5)*1.7*w,y=(grain(125+i*13+seed)-.5)*1.65*h,span=8+grain(i+5)*54
    line(g,'#9dd2c573',x,y,x+span,y,.8);line(g,'#9dd2c573',x,y,x,y+8,.8)
    if(i%3===0){echo(g,x+span,y,2.1,'#d1f7dfbc');line(g,'#89b7ad67',x+span+5,y,x+span+17,y)}
  }
  g.lineWidth=.85;g.strokeStyle='#89cab6a8';g.stroke(route)
  g.save();g.setLineDash([7,4,2,112]);g.lineDashOffset=-t*(principal?30:18)-seed*32;g.strokeStyle='#d4fff2';g.lineWidth=principal?2:1.5;g.stroke(route);g.restore()
  const sweep=((t*.12+seed*.214)%1+1)%1 * 2.8*w-1.42*w
  const scan=g.createLinearGradient(sweep-42,0,sweep+2,0);scan.addColorStop(0,'#bfefe000');scan.addColorStop(1,'#a0e6da1d');g.fillStyle=scan;g.fillRect(sweep-42,-h,44,2*h)
  for(let i=0;i<25;i++){
    const x=-w+6+i*7;if(x>w*.4)break
    line(g,i%5===0?'#bef1e3a6':'#acd5ca62',x,-h+2,x,-h+2+(i%5===0?7:3))
  }
  g.restore()
  const rim=g.createLinearGradient(-w,h,w,h);rim.addColorStop(0,'#bdede1de');rim.addColorStop(.32,'#8fb3a668');rim.addColorStop(1,'#84aea30a')
  line(g,rim,-w+4,h-3,-w*.22,h-3,1.8);line(g,'#dcf5e9',-w+4,h-3,-w+15,h-3,2.5)
  if(principal){
    line(g,'#b3e9dbcd',w*.55,-h-3,w*.9,-h-3,1);echo(g,w*.9+4,-h-3,2.7,'#ecfff3');
    g.fillStyle='#b8d8ce';g.font='8px Consolas,monospace';g.fillText('φ  /  07',-w+13,h+13)
    for(let j=0;j<4;j++){const d=13+j*4;line(g,j===1?'#b7f2e5':'#bee5d540',w+6,h-d,w+11,h-d)}
  }
  g.restore()
}
export function focusMark(g:Pen,t:number,approach:number) {
  const r=12+2*sin(t*1.3)-approach*3
  g.save();for(let i=0;i<4;i++) {
    g.rotate(Math.PI/2);line(g,'#dbf4e9d9',r,5,r,r,1.4);line(g,'#dbf4e990',r,r,4,r,1)
  } echo(g,0,0,3.5,'#ddfff3');g.fillStyle='#f1fff7';g.fillRect(-.85,-.85,1.7,1.7);g.restore()
}
export function sweepDial(g:Pen,x:number,y:number,r:number,t:number) {
  g.save();g.translate(x,y);g.scale(1,.78);const a=t*.68-1.42
  g.lineWidth=.9;for(let k=1;k<=3;k++) {g.beginPath();g.arc(0,0,r*k/3,.31,k===3?5.76:6.33);g.strokeStyle=k===3?'#9fcac7a1':'#a4d7c93b';g.stroke()}
  for(let i=0;i<36;i++){const d=TAU*i/36,v=r+(i%6===0?4:1.6);line(g,'#b0d4cb80',cos(d)*(r+1),sin(d)*(r+1),cos(d)*v,sin(d)*v,.8)}
  for(let i=0;i<8;i++){const angle=a-i*.035;g.beginPath();g.moveTo(0,0);g.arc(0,0,r-2,angle-.035,angle);g.closePath();g.fillStyle=`rgba(141,222,200,${.12-i*.012})`;g.fill()}
  line(g,'#ceefe4c9',0,0,cos(a)*(r-1),sin(a)*(r-1));line(g,'#84aaa35c',-r-4,0,r+6,0);line(g,'#84aaa34c',0,-r-4,0,r+4)
  for(let i=0;i<5;i++) {const d=grain(i+10)*TAU,rr=(.27+grain(i)*.57)*r;g.fillStyle=i===2?'#c67486':'#b9ded0';g.fillRect(cos(d)*rr,sin(d)*rr,1.7,1.7)}
  g.restore()
}
