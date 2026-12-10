'use strict';
const q=s=>document.querySelector(s), qa=s=>Array.from(document.querySelectorAll(s));
let english=false,period=12;
function setChoice(selector,element){for(const b of qa(selector))b.setAttribute('aria-pressed',String(element===b))}
const translated = qa('[data-en]').map(el=>[el,el.textContent]);
function changeLanguage(lang){
 english=lang==='en'; document.documentElement.lang=lang;
 document.title='Diego Pascual Ferrer · '+(english?'Software engineering':'Ingeniería de software');
 for(const [el,es] of translated)el.textContent=english?el.dataset.en:es;
 setChoice('[data-lang]',q('[data-lang="'+lang+'"]'));
 q('#rotate').title=english?'Rotate shape':'Girar figura';
 q('#rotate').setAttribute('aria-label',q('#rotate').title);
 q('#knot').setAttribute('aria-label',english?'Interactive 3D knot':'Nudo tridimensional interactivo');
 q('#chart').setAttribute('aria-label',english?'Simulated portfolio performance':'Evolución simulada de una cartera');
 q('#map').setAttribute('aria-label',english?'Shortest path through the maze':'Camino más corto entre dos puntos');
 q('#list-a').setAttribute('aria-label',english?"Ana's list":'Lista de Ana');
 q('#list-b').setAttribute('aria-label',english?"Leo's list":'Lista de Leo');
 drawChart();renderSync();
}
for(const button of qa('[data-lang]'))button.onclick=()=>changeLanguage(button.dataset.lang);
// The three meshes are built locally from parametric curves. No model or tracking requests.
const canvas=q('#knot'), ctx=canvas.getContext('2d');
const tau=2*Math.PI, {sin,cos}=Math, unit=p=>{const d=Math.hypot(...p)||1;return p.map(n=>n/d)}, minus=(a,b)=>a.map((v,i)=>v-b[i]), cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
let shape=0,theta=.28, tilt=-.21, spin=-.27, mesh=[], drag=null, requested=false;
function curve(t){
 if(shape===0)return [sin(t)+2*sin(2*t),cos(t)-2*cos(2*t),-1.13*sin(3*t)];
 if(shape===1)return [(2+cos(2*t))*cos(3*t),(2+cos(2*t))*sin(3*t),1.2*sin(4*t)];
 return [2.4*cos(t),2.4*sin(t),.27*sin(3*t)];
}
function rot([x,y,z]){
 const a=x*cos(theta)+z*sin(theta),b=-x*sin(theta)+z*cos(theta);
 const c=y*cos(tilt)-b*sin(tilt),d=y*sin(tilt)+b*cos(tilt);
 return [a*cos(spin)-c*sin(spin),a*sin(spin)+c*cos(spin),d]
}
function build(){
 mesh=[];const n=[208,246,136][shape],s=40,r=[.675,.435,.89][shape];
 for(let i=0;i<n;i++){
  const t=tau*i/n,p=curve(t),tan=unit(minus(curve(t+.001),curve(t-.001))),axis=unit(cross(tan,[0,0,1])),up=cross(tan,axis);
  const pts=[];
  for(let j=0;j<s;j++){
   const a=tau*j/s,normal=axis.map((v,k)=>v*cos(a)+up[k]*sin(a));
   pts.push({p:p.map((v,k)=>v+r*normal[k]),normal});
  }
  mesh.push(pts)
 }
 drawKnot()
}
function drawKnot(){
 requested=false;
 if(!ctx)return;
 const W=canvas.width,H=canvas.height,n=mesh.length,s=mesh[0].length;
 const grid=mesh.map(r=>r.map(o=>[...rot(o.p),...rot(o.normal)]));
 let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;const faces=[];
 for(let i=0;i<n;i++)for(let j=0;j<s;j++){
  const k=(i+1)%n,h=(j+1)%s,A=grid[i][j],B=grid[k][j],C=grid[k][h],D=grid[i][h];
  l=Math.min(l,A[0]);r=Math.max(r,A[0]);t=Math.min(t,A[1]);b=Math.max(b,A[1]);
  if(A[5]+B[5]+C[5]+D[5]<-.26)continue;
  faces.push({A,B,C,D,z:(A[2]+B[2]+C[2]+D[2])/4,i,j})
 }
 const scale=Math.min(W*.91/(r-l),H*.925/(b-t)),mx=W/2-(l+r)*scale/2,my=H/2-(t+b)*scale/2;
 ctx.clearRect(0,0,W,H);ctx.save();ctx.translate(mx,my);ctx.scale(scale,scale);
 ctx.lineJoin='round';
 faces.sort((a,b)=>a.z-b.z);
 const line=(A,B)=>{ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.stroke()};
 for(const {A,B,C,D,z,i,j} of faces){
  const nx=(A[3]+C[3])*.5,ny=(A[4]+C[4])*.5,nz=(A[5]+C[5])*.5;
  const light=Math.max(0,Math.min(1,-.38*nx-.73*ny+.55*nz));
  const spec=Math.pow(Math.max(0,-.24*nx-.54*ny+.80*nz),10),rim=Math.pow(1-Math.max(0,nz),2);
  const v=Math.max(.06,Math.min(1,.20+.74*light+.069*z));
  const shade='rgb('+Math.round(7+30*v+75*spec+23*rim)+','+Math.round(17+60*v+80*spec+26*rim)+','+Math.round(80+172*v+15*spec+26*rim)+')';
  ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.lineTo(C[0],C[1]);ctx.lineTo(D[0],D[1]);ctx.closePath();
  ctx.fillStyle=shade;ctx.fill();ctx.strokeStyle=shade;ctx.lineWidth=1.5/scale;ctx.stroke();
  ctx.lineWidth=1.25/scale;
  ctx.strokeStyle='rgba(200,233,255,'+(.34+.23*light)+')';line(A,D);
  ctx.strokeStyle='rgba(161,208,255,.35)';line(A,B);
 }
 ctx.restore()
}
function schedule(){if(!requested){requested=true;requestAnimationFrame(drawKnot)}}
function fit(){const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;const d=Math.max(1.7,Math.min(2.4,devicePixelRatio||1));canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);schedule()}
for(const button of qa('[data-shape]'))button.onclick=()=>{
 shape=Number(button.dataset.shape);theta=[.28,.28,.8][shape];tilt=[-.21,-.51,-.78][shape];spin=[-.27,.17,-.41][shape];setChoice('[data-shape]',button);build()
};
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,theta,tilt];canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{if(!drag)return;theta=drag[2]+(e.clientX-drag[0])*.009;tilt=drag[3]-(e.clientY-drag[1])*.009;schedule()};
canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=()=>{drag=null};
q('#rotate').onclick=()=>{theta+=.68;spin+=.28;schedule()};
build();fit();window.addEventListener('resize',fit);
// Fixed synthetic values. Time windows always use the selected window's starting value.
let seed=290;function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const prices=[100];for(let i=1;i<=144;i++)prices.push(prices[i-1]+.135+(random()-.51)*2.65+.21*Math.sin(i/6));
function drawChart(){
 const data=prices.slice(-12*period-1),lo=Math.min(...data),hi=Math.max(...data);
 const pts=data.map((v,i)=>[(5+487*i/(data.length-1)).toFixed(2),(125-110*(v-lo)/(hi-lo||1)).toFixed(2)]);
 const d='M'+pts.map(p=>p.join(' ')).join(' L');
 q('#line').setAttribute('d',d);q('#fill').setAttribute('d',d+' L492 143 H5 Z');
 q('#tip').setAttribute('cx',492);q('#tip').setAttribute('cy',pts.at(-1)[1]);
 q('#value').textContent=(data.at(-1)/data[0]-1).toLocaleString(english?'en-GB':'es-ES',{style:'percent',signDisplay:'exceptZero',minimumFractionDigits:2,maximumFractionDigits:2})
}
for(const b of qa('[data-month]'))b.onclick=()=>{period=+b.dataset.month;setChoice('[data-month]',b);drawChart()};
function drawMaze(){
 const columns=21,rows=8,N=columns*rows,start=0,goal=N-1;
 const adj=i=>[i%columns?i-1:-1,i%columns<columns-1?i+1:-1,i-columns,i+columns].filter(k=>k>=0&&k<N);
 let blocked,path;
 for(let round=0;round<240;round++){
  blocked=Array.from({length:N},(_,i)=>i!==start&&i!==goal&&random()<.285);
  const todo=[start],parent=new Map([[start,null]]);
  for(let k=0;k<todo.length;k++){const a=todo[k];if(a===goal)break;for(const b of adj(a))if(!parent.has(b)&&!blocked[b]){todo.push(b);parent.set(b,a)}}
  if(!parent.has(goal))continue;
  path=[];for(let i=goal;i!==null;i=parent.get(i))path.unshift(i);
  if(path.length>29)break
 }
 if(!path){blocked=Array(N).fill(false);path=[...Array.from({length:columns},(_,i)=>i),...Array.from({length:rows-1},(_,i)=>(i+2)*columns-1)]}
 const x=i=>i%columns*24+12,y=i=>Math.floor(i/columns)*24+12;
 let s=blocked.map((v,i)=>v?'<rect x="'+(x(i)-9.8)+'" y="'+(y(i)-9.8)+'" width="19.6" height="19.6" rx="3" fill="#ffffff38"/>':'<circle cx="'+x(i)+'" cy="'+y(i)+'" r="1.7" fill="#ffffff70"/>').join('');
 s+='<polyline points="'+path.map(i=>x(i)+','+y(i)).join(' ')+'" stroke="#baffcc" stroke-width="4" fill="none" stroke-linejoin="round"/>';
 for(const i of [start,goal])s+='<circle cx="'+x(i)+'" cy="'+y(i)+'" r="8" fill="#baffcc" stroke="#1735bc" stroke-width="3"/>';
 q('#map').innerHTML=s
}
// Shared-list demo. Two simulated devices, all local: changes reach the other phone after a short delay,
// and while Ana is offline her changes wait in a queue that is replayed when she reconnects.
const groceries=[['Leche','Milk'],['Pan','Bread'],['Tomates','Tomatoes'],['Café','Coffee'],['Huevos','Eggs']];
const lists={a:[false,true,false,false,false],b:[false,true,false,false,false]},syncButtons={a:[],b:[]},queue=new Map(),glow={};
let anaOffline=false;
for(const dev of ['a','b'])q('#list-'+dev).append(...groceries.map((_,i)=>{
 const li=document.createElement('li'),b=document.createElement('button');
 b.type='button';b.onclick=()=>tick(dev,i);syncButtons[dev].push(b);li.append(b);return li
}));
function flash(dev){const phone=q('#list-'+dev).parentElement;phone.classList.add('synced');clearTimeout(glow[dev]);glow[dev]=setTimeout(()=>phone.classList.remove('synced'),750)}
function renderSync(){
 for(const dev of ['a','b'])syncButtons[dev].forEach((b,i)=>{b.textContent=groceries[i][english?1:0];b.setAttribute('aria-pressed',String(lists[dev][i]))});
 const a=q('#status-a'),waiting=queue.size;
 a.textContent=anaOffline?(english?'Offline':'Sin conexión')+(waiting?' · '+waiting+(english?' queued':' en cola'):''):(english?'Online':'En línea');
 a.classList.toggle('off',anaOffline);
 q('#status-b').textContent=english?'Online':'En línea';
 const t=q('#offline');t.setAttribute('aria-pressed',String(anaOffline));
 t.textContent=anaOffline?(english?'Reconnect Ana':'Reconectar a Ana'):(english?'Disconnect Ana':'Desconectar a Ana');
}
function tick(dev,i){
 lists[dev][i]=!lists[dev][i];
 if(dev==='a'&&anaOffline)queue.set(i,lists.a[i]);
 else{
  const other=dev==='a'?'b':'a',value=lists[dev][i];
  setTimeout(()=>{if(other==='a'&&anaOffline)return;lists[other][i]=value;flash(other);renderSync()},420);
 }
 renderSync()
}
q('#offline').onclick=()=>{
 anaOffline=!anaOffline;renderSync();
 if(anaOffline)return;
 setTimeout(()=>{
  if(anaOffline)return;
  for(const [i,value] of queue)lists.b[i]=value;
  queue.clear();lists.a=lists.b.slice();flash('a');flash('b');renderSync()
 },420)
};
q('#again').onclick=drawMaze;drawMaze();changeLanguage(new URLSearchParams(location.search).get('lang')==='en'?'en':'es');
