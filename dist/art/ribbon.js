// A continuous sequence of locally rendered, printed civic field cards. The
// same mesh, pose equations, and original print designs are used by the movie.
const palette = ['9335FF','A45AFB','7D32DD','4A55E5','BD9BFC','3E6CE8','A24EFC','623DBD','75D7A6','DE8EE6','F48478','9ABFFB','8530E8','8270F4','6EB6A7'];
const order = [3,1,6,4,8,12,9,13,7,2,5,8,1,11,3,7,10,6,4,2,5,9,12,0,11,8,6,3,4,1,10,7,12,11,6,14,0,4,5,8,2,1,10];
const colors = palette.map(hex => [0,2,4].map(i => parseInt(hex.slice(i,i+2),16)/255));
const mod = (n,m) => (n%m+m)%m;
const clamp = (n,lo,hi) => Math.max(lo,Math.min(hi,n));
const bell = n => Math.exp(-n*n);
const {sin,cos} = Math;
const asset = name => new URL(name,import.meta.url).href;
const cards = Array.from({length:89},(_,j) => {
  const i=j-44, variant=mod(i+29,8);
  return {s:i*.445, color:colors[order[mod(i+21,order.length)]], print:variant===0||variant===5?mod(Math.floor((i+29)/6),4):-1, basis:new Float32Array(9), center:new Float32Array(3)};
});

function pose(sceneWidth,time,scroll,mx,my,hover) {
  const wave=time*.75+scroll*.95;
  const drift=.51*sin(wave)+.16*sin(2*wave+.3)+scroll*.30;
  const cameraYaw=.008*sin(wave-.1)+mx*.075, cameraPitch=.223+.013*sin(wave)+my*.045;
  const cy=cos(cameraYaw),sy=sin(cameraYaw),cp=cos(cameraPitch),sp=sin(cameraPitch);
  // Match the studio camera's rolled orientation, with projection around the optical axis.
  const view=new Float32Array([-cy,sy*sp,sy*cp, 0,-cp,sp, sy,cy*sp,cy*cp]);
  const eye=new Float32Array([sy*cp,sp,cy*cp]);
  const active=[];
  for(const c of cards) {
    const s=c.s;
    if(Math.abs(s)>sceneWidth*.5+2) continue;
    const t=s-drift, bend=bell((t-.15)/1.27), distance=s+mx*sceneWidth*.5;
    const focus=bell(distance/1.85)*hover;
    const x=s-.20*bell((t-.21)/1.3)+.043*sin(.46*s-wave)+distance*.12*focus;
    const y=-.24+.16*sin(t*.62-.3)+.18*sin(t*1.17+.3)+.73*bell((t-.49)/.86)-.19*bell((t+1.68)/.86)+.063*sin(.76*s-wave)+.17*focus;
    const z=.32*sin(t*.61)+1.05*bell((t+1.25)/1.35)-.68*bell((t-.57)/1.04)+.1*cos(wave-.45*s)+.13*focus;
    const twist=1.02*Math.tanh((.34+.91*sin(t*.60+.32)+.40*cos(t*1.04-.27)+.65*bell((t-.13)/1.5)+.24*sin(.54*s-wave))*.89)+.07*my*focus;
    const yaw=.80+.14*cos(.76*t+.1)+.045*bend+.055*sin(wave-.58*s)-.17*focus;
    const roll=.06*sin(.51*t)+.17*bell((t+1.7)/2)-.24*bell((t-1.0)/1.3)+.055*focus*my;
    const a=cos(yaw),b=sin(yaw),u=cos(twist),v=sin(twist),r=cos(roll),k=sin(roll);
    c.basis.set([r*a-k*v*b,k*a+r*v*b,-u*b, -k*u,r*u,v, r*b+k*v*a,k*b-r*v*a,u*a]);
    c.center.set([x,y,z]); active.push(c);
  }
  return {active,view,eye};
}

function roundedPlate() {
  const w=.84,h=1.20,r=.092,bevel=.018,depth=.035;
  const outline=[];
  for(const [x,y,q] of [[1,1,0],[-1,1,1],[-1,-1,2],[1,-1,3]]) {
    for(let j=0;j<=7;j++) {
      const angle=(q+j/7)*Math.PI/2;
      outline.push([x*(w-r),y*(h-r),cos(angle),sin(angle)]);
    }
  }
  const verts=[],idx=[],rings=[],len=outline.length;
  function vertex(x,y,z,nx,ny,nz){verts.push(x,y,z,nx,ny,nz,x/(2*w)+.5,y/(2*h)+.5);}
  for(const angle of [-90,-65,-35,0,0,35,65,90]) {
    const rad=angle*Math.PI/180,cn=cos(rad),sn=sin(rad);
    const side=angle<0||(angle===0&&rings.length===3)?-1:1;
    rings.push(verts.length/8);
    for(const [cx,cy,nx,ny] of outline) vertex(cx+nx*(r-bevel+bevel*cn),cy+ny*(r-bevel+bevel*cn),side*(depth-bevel)+bevel*sn,nx*cn,ny*cn,sn);
  }
  for(let j=0;j<rings.length-1;j++) for(let k=0;k<len;k++) {
    const a=rings[j]+k,b=rings[j]+(k+1)%len,c=rings[j+1]+k,d=rings[j+1]+(k+1)%len;
    idx.push(a,b,c,b,d,c);
  }
  for(const [ring,side] of [[rings[0],-1],[rings[rings.length-1],1]]) {
    const center=verts.length/8;vertex(0,0,side*depth,0,0,side);
    for(let i=0;i<len;i++){const a=ring+i,b=ring+(i+1)%len;idx.push(center,side===1?a:b,side===1?b:a);}
  }
  return [new Float32Array(verts),new Uint16Array(idx)];
}

const vertexShader=`
attribute vec3 position,normal; attribute vec2 uv;
uniform mat3 rotation,view,lightView; uniform vec3 center; uniform vec2 scale; uniform bool shadowPass;
varying vec3 surface,shadowPosition; varying vec2 printUV;
void main(){vec3 point=rotation*position+center;vec3 camera=view*point;
  shadowPosition=lightView*point;
  gl_Position=shadowPass?vec4(shadowPosition,1.):vec4(camera.xy*scale,-camera.z/18.,1.);
  surface=rotation*normal;printUV=uv;}`;
const depthShader=`precision highp float;
void main(){vec2 rg=fract(gl_FragCoord.z*vec2(1.,255.));rg.x-=rg.y/255.;gl_FragColor=vec4(rg,0.,1.);}`;
const paintShader=`precision highp float;
uniform vec3 dye,eyeDirection;uniform float printID,shadowStep;uniform sampler2D prints,shadows;
varying vec3 surface,shadowPosition;varying vec2 printUV;
float compare(vec2 p,float z){vec2 rg=texture2D(shadows,p).rg;return smoothstep(-.0013,.0013,dot(rg,vec2(1.,1./255.))-z);}
void main(){
  vec3 N=normalize(surface),V=eyeDirection,L=normalize(vec3(-.64,.79,.59)),W=normalize(vec3(.75,.61,.35)),K=normalize(vec3(.13,.62,-.81));
  vec3 loc=shadowPosition*.5+.5;float z=loc.z-.00115-.00165*(1.-max(0.,dot(N,L)));
  float vis=(compare(loc.xy+vec2(-.87,.36)*shadowStep,z)+compare(loc.xy+vec2(.67,.71)*shadowStep,z)+compare(loc.xy+vec2(.33,-.9)*shadowStep,z)+compare(loc.xy+vec2(-.38,-.41)*shadowStep,z)+compare(loc.xy,z))*.2;
  vec3 pigment=pow(dye,vec3(2.2));
  if(printID>=0.){vec2 uv=clamp(printUV,.003,.997);float ink=texture2D(prints,vec2((printID+uv.x)*.25,uv.y)).r;pigment=mix(pigment,mix(pigment*.32,pigment*1.06+vec3(.19),pow(ink,1.25)),.85);}
  float softbox=smoothstep(-.18,1.08,printUV.x*.6+(1.-printUV.y)*.55);float skirt=smoothstep(.62,1.13,length((printUV-vec2(.48,.34))*vec2(1.07,.76)));
  float light=(.39+.081*N.y+.91*max(0.,dot(N,L))*vis+.46*max(0.,dot(N,W))+.5*max(0.,dot(N,K)))*mix(.78,1.,vis)*(.88+.21*softbox-.075*skirt);
  vec3 R=reflect(-V,N);float strip=pow(max(0.,dot(R,normalize(vec3(-.34,.56,.76)))),11.);float strip2=pow(max(0.,dot(R,normalize(vec3(.48,.57,-.62)))),16.);
  float edge=pow(1.-max(0.,dot(N,V)),2.85);vec3 spec=mix(vec3(.91,.94,1.),pigment*.65+.35,.36);
  vec3 color=pigment*light+spec*(.019+.13*strip*vis+.16*strip2+.089*edge+.031*softbox*softbox);
  gl_FragColor=vec4(pow(clamp(color,0.,1.),vec3(1./2.2)),1.);}`;
function normalized(a) { const len=Math.hypot(...a);return a.map(v=>v/len); }
const L=normalized([-.64,.79,.59]);
const lightX=normalized([L[2],0,-L[0]]);
const lightY=[L[1]*lightX[2],L[2]*lightX[0]-L[0]*lightX[2],-L[1]*lightX[0]];
const lightView=new Float32Array([lightX[0]/13,lightY[0]/9,-L[0]/15,lightX[1]/13,lightY[1]/9,-L[1]/15,lightX[2]/13,lightY[2]/9,-L[2]/15]);

function webglRibbon(host,onLost) {
  const canvas=document.createElement('canvas');
  const gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,premultipliedAlpha:true,powerPreference:'low-power'});
  if(!gl) throw Error('WebGL unavailable');
  function shader(type,source) {
    const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  const vs=shader(gl.VERTEX_SHADER,vertexShader);
  function program(src) {
    const p=gl.createProgram();gl.attachShader(p,vs);gl.attachShader(p,shader(gl.FRAGMENT_SHADER,src));
    ['position','normal','uv'].forEach((name,i)=>gl.bindAttribLocation(p,i,name));gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const u={};for(const name of ['rotation','view','lightView','center','scale','shadowPass','eyeDirection','dye','printID','prints','shadows','shadowStep'])u[name]=gl.getUniformLocation(p,name);
    return {p,u};
  }
  const depth=program(depthShader),paint=program(paintShader);const [verts,indices]=roundedPlate();
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,verts,gl.STATIC_DRAW);
  for(const [i,n,off] of [[0,3,0],[1,3,12],[2,2,24]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,32,off);}
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  const size=1024,shadow=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,shadow);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  for(const t of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,t,gl.NEAREST);
  for(const t of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,t,gl.CLAMP_TO_EDGE);
  const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,shadow,0);
  const rb=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,rb);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,size,size);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rb);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Shadow buffer unavailable');gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  const atlas=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,atlas);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([145,145,145,255]));gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  const img=new Image();img.onload=()=>{if(gl.isContextLost())return;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,atlas);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);};img.src=asset('print-atlas.webp');
  gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();canvas.remove();onLost();});
  canvas.style.cssText=layerStyle;host.append(canvas);
  function draw(w,h,time,scroll,mx,my,hover) {
    const ratio=Math.min(window.devicePixelRatio||1,1.6,2400/w);const pw=Math.max(1,Math.round(w*ratio)),ph=Math.max(1,Math.round(h*ratio));
    if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
    const height=4.82,width=height*w/h;const {active,eye,view}=pose(width,time,scroll,mx,my,hover);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.viewport(0,0,size,size);gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(depth.p);
    gl.uniform1i(depth.u.shadowPass,1);gl.uniformMatrix3fv(depth.u.lightView,false,lightView);gl.disable(gl.DITHER);
    for(const c of active){gl.uniformMatrix3fv(depth.u.rotation,false,c.basis);gl.uniform3fv(depth.u.center,c.center);gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);}
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,pw,ph);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DITHER);gl.useProgram(paint.p);
    const u=paint.u;gl.uniform1i(u.shadowPass,0);gl.uniformMatrix3fv(u.view,false,view);gl.uniformMatrix3fv(u.lightView,false,lightView);gl.uniform3fv(u.eyeDirection,eye);gl.uniform2f(u.scale,2/width,2/height);gl.uniform1f(u.shadowStep,2.1/size);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,atlas);gl.uniform1i(u.prints,0);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,shadow);gl.uniform1i(u.shadows,1);
    for(const c of active){gl.uniformMatrix3fv(u.rotation,false,c.basis);gl.uniform3fv(u.center,c.center);gl.uniform3fv(u.dye,c.color);gl.uniform1f(u.printID,c.print);gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);}
  }
  return {canvas,draw};
}

const layerStyle='position:absolute;inset:0;display:block;width:100%;height:100%;pointer-events:none;';

// A geometric fallback for browsers that have disabled both media playback and WebGL.
function canvasRibbon(host) {
  const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d');if(!ctx)return null;
  canvas.style.cssText=layerStyle;host.append(canvas);
  const cardPath=new Path2D();const w=.84,h=1.2,r=.092;
  cardPath.moveTo(-w+r,-h);cardPath.lineTo(w-r,-h);cardPath.quadraticCurveTo(w,-h,w,-h+r);cardPath.lineTo(w,h-r);cardPath.quadraticCurveTo(w,h,w-r,h);cardPath.lineTo(-w+r,h);cardPath.quadraticCurveTo(-w,h,-w,h-r);cardPath.lineTo(-w,-h+r);cardPath.quadraticCurveTo(-w,-h,-w+r,-h);
  function draw(width,height,time,scroll,mx,my,hover) {
    const dpi=Math.min(window.devicePixelRatio||1,1.5,2000/width),pw=Math.round(width*dpi),ph=Math.round(height*dpi);
    if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
    const sceneHeight=4.82,sceneWidth=sceneHeight*width/height,unit=ph/sceneHeight;
    const {active,view,eye}=pose(sceneWidth,time,scroll,mx,my,hover);
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
    const right=[view[0],view[3],view[6]],up=[view[1],view[4],view[7]];
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,pw,ph);
    active.sort((a,b)=>dot(a.center,eye)-dot(b.center,eye));
    for(const c of active){
      const b=c.basis,x=b.subarray(0,3),y=b.subarray(3,6),n=b.subarray(6,9);
      const cover=Math.abs(dot(n,eye));const front=dot(n,eye)>0?1:-1;
      const lit=.76+Math.max(0,front*dot(n,L))*.27;
      const rgb=(shade,white=0)=>'rgb('+c.color.map(v=>Math.round(255*clamp(v*shade+white,0,1))).join(',')+')';
      ctx.setTransform(dot(x,right)*unit,-dot(x,up)*unit,dot(y,right)*unit,-dot(y,up)*unit,pw/2+dot(c.center,right)*unit,ph/2-dot(c.center,up)*unit);
      const fill=ctx.createLinearGradient(-w,-h,w,h);fill.addColorStop(0,rgb(lit+.02,.07));fill.addColorStop(.6,rgb(lit));fill.addColorStop(1,rgb(lit*.83));ctx.fillStyle=fill;ctx.fill(cardPath);ctx.strokeStyle=rgb(.83,.08);ctx.lineWidth=.018+Math.max(0,.018*(1-cover));ctx.stroke(cardPath);
    }
  }
  return {canvas,draw};
}
function mountRibbon(host) {
  const preference=window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused=document.documentElement.dataset.motion==='paused'||(!document.documentElement.dataset.motion&&preference.matches);
  let inspecting=host.closest('.field-stage')?.dataset.view==='detail';
  let visible=true,frame=0,lastTime=0,time=0,graphics=null,video=null,mode='poster';
  let aimX=0,aimY=0,hover=0,mx=0,my=0,amount=0,scroll=0,drag=null;
  let lastScroll=window.scrollY,lastScrollAt=0,videoWaiting=false;
  let mediaTimeout=0,chosenFormat=0;
  const canMove=()=>!paused&&!inspecting&&visible&&!document.hidden;
  const reveal=kind=>{host.dataset.render=kind;host.style.backgroundImage='none';};
  const poster=()=>{
    host.dataset.render='poster';host.style.backgroundImage=`url("${asset('ribbon.webp')}")`;
    host.style.backgroundSize='cover';host.style.backgroundPosition='center';host.style.backgroundRepeat='no-repeat';
  };
  function stop(){if(frame)cancelAnimationFrame(frame);frame=0;lastTime=0;if(video)video.pause();}
  function requestFrame(){if(canMove()&&graphics&&!frame)frame=requestAnimationFrame(draw);}
  function draw(now){
    frame=0;if(!canMove()||!graphics)return;
    if(lastTime&&now-lastTime<1000/46){requestFrame();return;}
    const dt=lastTime?Math.min(.065,(now-lastTime)/1000):0;
    lastTime=now;time+=dt;const ease=1-Math.exp(-dt*5.5);
    mx+=(aimX-mx)*ease;my+=(aimY-my)*ease;amount+=(hover-amount)*ease;
    scroll+=(clamp(window.scrollY/Math.max(window.innerHeight,400),0,1.7)-scroll)*ease;
    const box=host.getBoundingClientRect();
    if(box.width&&box.height){graphics.draw(box.width,box.height,time,scroll,mx,my,amount);reveal(mode);}
    requestFrame();
  }
  function software(){
    clearTimeout(mediaTimeout);videoWaiting=false;
    if(video){const oldVideo=video;video=null;oldVideo.pause();oldVideo.removeAttribute('src');oldVideo.load();oldVideo.remove();}
    if(graphics)graphics.canvas.remove();graphics=canvasRibbon(host);
    mode=graphics?'canvas':'poster';if(!graphics)poster();else requestFrame();
  }
  function playVideo(){
    if(!video||!canMove()||(drag&&drag.scrub))return;
    const current=video;const attempt=current.play();
    if(attempt&&attempt.catch)attempt.catch(error=>{
      if(video===current&&error.name==='NotAllowedError'&&canMove())software();
    });
  }
  function surfaceColor(){
    let element=host;
    while(element){const c=getComputedStyle(element).backgroundColor;if(c!=='transparent'&&!/^rgba\([^)]*,\s*0\)$/.test(c))return c;element=element.parentElement;}
    return '#fff';
  }
  function movie(){
    if(graphics){graphics.canvas.remove();graphics=null;}
    poster();mode='video';const player=document.createElement('video');video=player;
    player.style.cssText=layerStyle+'object-fit:cover;mix-blend-mode:multiply;visibility:hidden;';
    player.muted=true;player.defaultMuted=true;player.playsInline=true;player.loop=true;player.preload='auto';
    player.setAttribute('muted','');player.setAttribute('playsinline','');player.setAttribute('aria-hidden','true');
    player.disablePictureInPicture=true;host.style.backgroundColor=surfaceColor();host.append(player);
    const formats=[['video/webm; codecs="vp9"','ribbon-loop.webm'],['video/mp4; codecs="avc1.42E01E"','ribbon-loop.mp4']].filter(([type])=>player.canPlayType(type));
    chosenFormat=0;
    function next(){
      if(video!==player)return;clearTimeout(mediaTimeout);
      if(chosenFormat>=formats.length){software();return;}
      const file=formats[chosenFormat++][1];videoWaiting=true;player.src=asset(file);playVideo();
      mediaTimeout=setTimeout(()=>{if(video===player&&videoWaiting)next();},6500);
    }
    player.addEventListener('error',next);
    player.addEventListener('playing',()=>{
      if(video!==player)return;
      clearTimeout(mediaTimeout);videoWaiting=false;reveal('video');player.style.visibility='visible';
      if(!canMove())player.pause();
    });
    player.addEventListener('canplay',()=>{if(video===player){videoWaiting=false;clearTimeout(mediaTimeout);playVideo();}});
    next();
  }
  function start(){
    if(!canMove())return;
    if(mode==='poster'&&!graphics&&!video){
      try{graphics=webglRibbon(host,()=>{graphics=null;movie();});mode='webgl';}
      catch{movie();}
    }
    if(mode==='video')playVideo();else requestFrame();
  }
  function point(e){
    const box=host.getBoundingClientRect();if(!box.width||!box.height)return;
    aimX=clamp((e.clientX-box.left)/box.width*2-1,-1,1);aimY=clamp(1-(e.clientY-box.top)/box.height*2,-1,1);hover=1;
    if(video&&canMove()){
      if(drag&&Math.abs(e.clientX-drag.x)>7&&Number.isFinite(video.duration))drag.scrub=true;
      if(drag&&drag.scrub){video.pause();video.currentTime=mod(drag.start+(e.clientX-drag.x)/box.width*video.duration*.75,video.duration);}
      else video.playbackRate=1+.22*Math.abs(aimX);
    }
  }
  function release(){drag=null;hover=0;aimX=0;aimY=0;if(video){video.playbackRate=1;playVideo();}}
  host.addEventListener('pointermove',point,{passive:true});
  host.addEventListener('pointerdown',e=>{if(video&&canMove())drag={x:e.clientX,start:video.currentTime,scrub:false};point(e);},{passive:true});
  host.addEventListener('pointerup',release,{passive:true});host.addEventListener('pointerleave',release,{passive:true});host.addEventListener('pointercancel',release,{passive:true});
  window.addEventListener('scroll',()=>{
    if(!video||!canMove()||drag)return;
    const now=performance.now(),delta=window.scrollY-lastScroll;
    if(Math.abs(delta)>2&&now-lastScrollAt>75&&Number.isFinite(video.duration)&&!video.seeking){
      video.currentTime=mod(video.currentTime+clamp(delta*.002,-.22,.22),video.duration);
      lastScrollAt=now;
    }
    lastScroll=window.scrollY;
  },{passive:true});
  document.addEventListener('ribbon:pause',e=>{paused=Boolean(e.detail);if(paused)stop();else start();});
  document.addEventListener('ribbon:inspect',e=>{inspecting=Boolean(e.detail);if(inspecting)stop();else start();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else start();});
  if('IntersectionObserver'in window)new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)start();else stop();}).observe(host);
  if('ResizeObserver'in window)new ResizeObserver(()=>{
    if(!paused||!graphics)return;const b=host.getBoundingClientRect();if(b.width&&b.height)graphics.draw(b.width,b.height,time,scroll,mx,my,amount);
  }).observe(host);
  poster();start();
}

const host=document.getElementById('ribbon-art');
if(host)mountRibbon(host);
