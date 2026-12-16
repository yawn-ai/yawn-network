// SPDX-License-Identifier: MIT
// Lantern Trail. All artwork is drawn from pixels in this module.
const W = 384, H = 216
const blooms = [[61,148],[132,102],[204,146],[278,92],[339,132]]
const full = (1 << blooms.length) - 1
const gold = '#ffcd42', blue = '#73f4ff', ink = '#101e38'
const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const next = mask => Math.min(full, mask * 2 + 1)
const count = mask => Math.log2(mask+1)
const near = (p,[x,y]) => Math.hypot(p.x-x,p.y-y) <= 13
const prefix = value => Number.isInteger(value) && value >= 0 && value <= full && !(value & (value+1))
const fields = ['k','n','x','y','lit','ack']

// Only accept data properties on plain objects. Never merge a received object
// into local state or use it for a DOM label.
function packet(raw) {
  try {
    if (!raw || typeof raw !== 'object') return null
    const proto = Object.getPrototypeOf(raw)
    if (proto !== null && proto !== Object.prototype) return null
    if (Reflect.ownKeys(raw).length !== fields.length) return null
    const [k,n,x,y,lit,ack] = fields.map(key => Object.getOwnPropertyDescriptor(raw,key)?.value)
    if (k !== 'fly' || !Number.isSafeInteger(n) || n < 1 || n > 2147483647) return null
    if (!Number.isInteger(x) || x < 10 || x > W-10 || !Number.isInteger(y) || y < 23 || y > H-16) return null
    if (!prefix(lit) || !prefix(ack) || lit > next(ack) || ack > next(lit)) return null
    return {n,x,y,lit,ack}
  } catch { return null }
}

// Each firefly owns its own five sparks. Progress is the intersection, never
// a command from the other player. Repeat a contact until it is acknowledged.
export function createFlight(host) {
  const start = side => ({x:side?26:43, y:side?161:108, lit:0, ack:0, n:0})
  const me = start(host), peer = start(!host)
  let last = -Infinity, previous = ''
  return {
    me, peer,
    get progress() { return count(me.lit & peer.lit) },
    move(x,y) {
      me.x = clamp(x,10,W-10)
      me.y = clamp(y,23,H-16)
      const flower = blooms[this.progress]
      if (flower && me.lit <= peer.lit && me.lit === peer.ack && near(me,flower)) {
        me.lit = next(me.lit)
      }
    },
    sample(now) {
      if (now-last < 115 || me.n >= 2147483647) return null
      const [x,y] = peer.ack < me.lit
        ? blooms[count(me.lit)-1] : [Math.round(me.x),Math.round(me.y)]
      const key = [x,y,me.lit,peer.lit].join(',')
      // Even a resting player briefly repeats their position in case the other
      // player joined late or the acknowledgment was lost.
      if (key === previous && now-last < (peer.ack === me.lit ? 2400 : 850)) return null
      previous = key
      last = now
      return {k:'fly',n:++me.n,x,y,lit:me.lit,ack:peer.lit}
    },
    receive(raw) {
      const p = packet(raw)
      if (!p || p.n <= peer.n || p.ack < peer.ack || p.ack > me.lit ||
          p.lit < peer.lit || p.lit > next(peer.lit)) return false
      if (p.lit > peer.lit && !near(p,blooms[count(peer.lit)])) return false
      Object.assign(peer,p)
      return true
    }
  }
}

// Quantized silhouettes and a fixed seed keep scenery identical on both peers.
function scenery(canvas) {
  const c = canvas.getContext('2d')
  let seed = 73621
  const rand = () => (seed = seed*16807 % 2147483647)/2147483647
  const pixel = (x,y,w,h,color) => {
    c.fillStyle = color
    c.fillRect(Math.round(x),Math.round(y),w,h)
  }
  function oval(x,y,w,h,color) {
    for(let j=-h;j<=h;j++){
      const half=Math.round(w*Math.sqrt(1-j*j/(h*h)))
      pixel(x-half,y+j,half*2+1,1,color)
    }
  }
  const sky=c.createLinearGradient(0,0,0,165)
  for(const [p,color] of [[0,'#141b40'],[.45,'#29527e'],[.81,'#62b4af'],[1,'#77d6ae']])sky.addColorStop(p,color)
  pixel(0,0,W,H,sky)
  for(let i=0;i<200;i++){
    pixel(rand()*W,rand()*108,1,1,rand()>.55?'#c2e9fb':'#87b4d0')
  }
  const moon=c.createRadialGradient(211,38,3,211,38,54)
  moon.addColorStop(0,'#fff9b866');moon.addColorStop(1,'#ffdf9500')
  pixel(153,0,116,94,moon)
  oval(211,38,18,18,'#fbd584')
  oval(211,37,17,17,'#fff5bf')
  oval(203,33,3,2,'#fce6aa')
  oval(210,26,2,1,'#fce6aa')
  oval(218,43,4,3,'#fce6aa')
  for(const [x,y,w] of [[178,45,30],[182,47,49],[212,42,40],[210,44,29],[92,65,51],[245,63,26]]){
    pixel(x,y,w,2,'#bee6d3aa')
  }
  for(let layer=0;layer<3;layer++){
    const color=['#386384','#285379','#1d4269'][layer]
    for(let x=0;x<W;x+=2){
      const y=84+layer*15+Math.sin(x*.037+layer*2)*10+Math.cos(x*.082)*4
      pixel(x,y,2,150,color)
    }
  }
  for(let layer=0;layer<2;layer++){
    const col=layer?'#133d54':'#21566a'
    for(let x=0;x<W;x+=7+Math.floor(rand()*12)){
      const y=70+layer*15+(1-Math.abs(x-190)/190)*31+rand()*23
      for(let i=0;i<6;i++)for(let j=0;j<13;j++){
        const r=Math.floor(j*(.4+i*.075))
        pixel(x-r,y+7*i+j,2*r+1,1,col)
      }
      pixel(x-2,y+47,4,43,col)
    }
  }
  function tuft(x,y,w,h,color,lit) {
    oval(x,y,w,h,color)
    for(let j=0;j<11;j++){
      const dx=(rand()*2-1)*w, dy=-Math.sqrt(1-dx*dx/(w*w))*h
      oval(x+dx,y+dy,4,3,color)
      if(rand()>.35)pixel(x+dx-2,y+dy-3,4,1,lit)
    }
  }
  for(let x=-10;x<W+20;x+=16)tuft(x,150+Math.sin(x*.085)*9,21,16,'#195358','#3a9280')
  pixel(0,146,W,70,'#145358')
  // Ancient arching trunks framing the opening in the canopy.
  for(const side of [-1,1]){
    for(const [a,width,base,edge] of [[92,12,'#173650','#2b536e'],[30,23,'#101f3a','#22455d']]){
      for(let y=0;y<173;y+=2){
        const x=side===-1?a:W-a
        const tilt=side*(Math.sin(y*.038)*3+(y<55?(y-55)*.6:0))
        const r=width+(y>127?(y-127)*.46:0)
        pixel(x+tilt-r,y,Math.ceil(r*2),2,base)
        pixel(x+tilt-side*(r-3),y,3,2,edge)
        if(y%14<10)pixel(x+tilt-side*(r-7),y,2,2,edge)
        if(y<85)pixel(x+tilt+side*(y-80)*.61,y,8,3,base)
      }
    }
  }
  for(let x=-12;x<410;x+=12){
    const height=28-36*Math.sin(Math.PI*x/W)+rand()*9
    tuft(x,height,23,16,'#103148','#1d5d66')
    tuft(x,height-9,24,12,'#0c223a','#204b63')
    if(rand()>.6){
      const end=height+18+rand()*26
      pixel(x,height+4,1,Math.round(end-height),'#102740')
      pixel(x-1,end,3,4,'#febd55');pixel(x,end,1,3,'#fff9b3')
    }
  }
  for(let x=0;x<W;x++){
    const y=Math.floor(157+12*Math.sin(x*.035)+7*Math.cos(x*.07))
    pixel(x,y,1,H-y,'#0d363e')
    pixel(x,y,1,3,'#29856c')
    if(rand()>.55)pixel(x,y-rand()*4,1,4,'#3ca77c')
  }
  for(let i=0;i<270;i++){
    const x=rand()*W,y=169+rand()*37
    pixel(x,y,2+Math.floor(rand()*4),1,rand()>.5?'#185254':'#143f4d')
  }
  for(let x=-10;x<W+20;x+=14){
    const y=202+14*Math.sin(x*.049)+rand()*9
    tuft(x,y,19,12,'#0b2434','#176054')
    tuft(x,y+12,20,10,'#071d2c','#114551')
  }
  for(const [x,y] of [[12,177],[18,173],[87,183],[93,186],[183,182],[301,178],[309,175],[371,188]]){
    pixel(x-1,y,3,7,'#f3cfac');pixel(x-4,y-2,9,3,'#ec6d67')
    pixel(x-2,y-4,5,2,'#ff9672');pixel(x-2,y-2,2,1,'#fff3ce')
  }
  for(const [x,y] of blooms){
    const h=178+Math.floor(Math.sin(x*.04)*6)-y
    for(let j=7;j<h;j++){
      const sx=x+Math.sin(j*.14)*2
      pixel(sx-1,y+j,3,1,'#164948');pixel(sx-1,y+j,1,1,'#62c68c')
      if(j%13===1){
        const dir=j%2?1:-1
        oval(sx+dir*4,y+j-2,4,2,'#329776')
        pixel(sx+dir*4-2,y+j-4,4,1,'#86d496')
      }
    }
  }
  return canvas
}


function paint(c,back,game,friend,host,aim,t) {
  c.drawImage(back,0,0)
  const px = (x,y,w,h,color) => {
    c.fillStyle=color
    c.fillRect(Math.round(x),Math.round(y),w,h)
  }
  const glow = (x,y,r,tint) => {
    const light = c.createRadialGradient(x,y,0,x,y,r)
    light.addColorStop(0,tint+'99');light.addColorStop(.5,tint+'38');light.addColorStop(1,tint+'00')
    px(x-r,y-r,r*2,r*2,light)
  }
  const star = (x,y,r,color) => {
    px(x-r,y,r*2+1,1,color);px(x,y-r,1,r*2+1,color);px(x,y,1,1,'#fffce3')
  }
  const done=game.progress
  for(let i=0;i<49;i++){
    const x=(i*97)%W+Math.sin(t*.31+i)*7, y=25+i*31%157+Math.cos(t*.5+i)*5
    const pulse=Math.sin(i*4+t*1.6)
    if(pulse>.82)star(x,y,1,'#ffc656')
    else px(x,y,1,1,pulse>0?'#ffdf93':'#98c6cc88')
  }
  for(let i=1;i<blooms.length;i++){
    const [x,y]=blooms[i-1], [u,v]=blooms[i]
    for(let j=1;j<12;j++){
      const f=j/12
      px(x+(u-x)*f-1,y+(v-y)*f-10*Math.sin(Math.PI*f),2,2,i<=done?'#ffe080':'#8ac1b2')
    }
  }
  blooms.forEach(([x,y],i)=>{
    const active=i===done, lit=i<done
    const color=lit?'#ffe67e':active?'#fff8df':'#72acb6'
    const petal=lit?'#ffb239':active?'#ffeac3':'#427689'
    if(lit||active)glow(x,y,lit?30:19+2*Math.cos(t*3),lit?gold:'#fffbc4')
    if(active){
      const offset=16+Math.round(Math.sin(t*3)*2)
      for(let j=0;j<4;j++)px(x-4+j,y-offset+j,9-2*j,1,gold)
    }
    for(const [dx,dy] of [[-6,0],[6,0],[0,-6],[0,6]]){
      px(x+dx-3,y+dy-3,7,7,ink)
      px(x+dx-2,y+dy-2,5,5,petal)
      px(x+dx-1,y+dy-2,3,1,color)
    }
    px(x-5,y-3,11,7,ink);px(x-3,y-5,7,11,ink)
    px(x-3,y-2,7,5,lit?'#fffde1':'#193052')
    const left=host?game.me:game.peer, right=host?game.peer:game.me
    px(x-3,y-2,3,5,left.lit&(1<<i)?gold:'#244365')
    px(x+1,y-2,3,5,right.lit&(1<<i)?blue:'#244365')
    if(lit)star(x,y,3,'#fffad3')
  })
  if(aim)star(aim.x,aim.y,4,'#fff8db')
  function bug(p,side,mine){
    const tint=side?gold:blue
    // The two lights nest on opposite sides of a shared bloom.
    const dx=Math.hypot(game.me.x-friend.x,game.me.y-friend.y)<19?(side?-10:10):0
    const x=Math.round(clamp(p.x+dx,9,W-10))
    const y=Math.round(p.y+(side?-1:1)*Math.sin(t*3)*2)
    const flap=Math.round((1+Math.sin(t*16))*1.5)
    glow(x,y+2,22,tint)
    for(const s of [-1,1]){
      px(x+s*6-2,y-3-flap,5,5,ink);px(x+s*6-1,y-3-flap,3,4,'#d5fffc')
      px(x+s*7,y-2-flap,1,2,'#6bc1ce')
      px(x+s*2,y-7,1,4,ink);px(x+s*3,y-8,1,2,tint)
    }
    px(x-4,y-5,9,11,ink);px(x-5,y-3,11,7,ink);px(x-2,y+6,5,1,ink)
    px(x-3,y-4,7,2,tint);px(x-3,y-2,7,3,'#253352')
    px(x-2,y-2,1,2,'#ffffec');px(x+2,y-2,1,2,'#ffffec')
    px(x-3,y+2,7,2,tint);px(x-2,y+4,5,2,tint);px(x-1,y+2,3,2,'#fffde7')
    if(mine){
      // Four white corners distinguish the local player without color.
      for(const sx of [-1,1])for(const sy of [-1,1]){
        px(x+sx*10-(sx>0?3:0),y+sy*9,4,1,'#fffbe8')
        px(x+sx*10,y+sy*9-(sy>0?3:0),1,4,'#fffbe8')
      }
    }
  }
  bug(friend,!host,false)
  bug(game.me,host,true)
  if(done===blooms.length){
    for(let i=0;i<47;i++)star((i*47)%W,H-(t*15+i*41)%H,i%3,'#ffd875')
  }
}

export function mountLevel(container,{host,send}) {
  const doc=container.ownerDocument,win=doc.defaultView
  const game=createFlight(host)
  const friend={...game.peer}
  const held=new Set()
  const motion=win.matchMedia('(prefers-reduced-motion: reduce)')
  const controls=new win.AbortController()
  const on=(el,type,fn)=>el.addEventListener(type,fn,{signal:controls.signal})
  const node=(tag,parent,text)=>{
    const n=doc.createElement(tag)
    if(text)n.textContent=text
    parent.append(n)
    return n
  }
  const section=node('section',container)
  section.className='firefly-level'
  section.setAttribute('aria-label','Lantern Trail')
  const heading=node('div',section)
  heading.className='fly-heading'
  node('strong',heading,'Lantern Trail')
  const total=node('span',heading)
  const canvas=node('canvas',section)
  canvas.width=W;canvas.height=H;canvas.tabIndex=0
  canvas.setAttribute('aria-label','Thought forest. Move with arrows or WASD. Press Space to fly to the next flower.')
  const c=canvas.getContext('2d',{alpha:false})
  c.imageSmoothingEnabled=false
  const back=doc.createElement('canvas')
  back.width=W;back.height=H
  scenery(back)
  const row=node('div',section)
  row.className='fly-controls'
  const copy=node('div',row)
  const status=node('strong',copy)
  status.setAttribute('role','status')
  status.setAttribute('aria-live','polite')
  node('p',copy,'Tap a flower or use the arrow keys. Each bloom needs a spark from both of you.')
  const button=node('button',row)
  button.type='button'
  const role=host?'Gold':'Blue'
  const keys=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyA','KeyD','KeyS','KeyW']
  let frame,then,aim=null,lastStatus='',finished=false
  function guide(){
    const target=blooms[game.progress]
    if(target && game.me.lit<=game.peer.lit)aim={x:target[0],y:target[1]}
  }
  on(button,'click',guide)
  on(canvas,'pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return
    canvas.focus({preventScroll:true})
    const rect=canvas.getBoundingClientRect()
    if(!rect.width||!rect.height)return
    const x=clamp(Math.round((e.clientX-rect.left)*W/rect.width),10,W-10)
    const y=clamp(Math.round((e.clientY-rect.top)*H/rect.height),23,H-16)
    const goal=blooms[game.progress]
    if(goal&&Math.hypot(x-goal[0],y-goal[1])<=20)guide()
    else aim={x,y}
  })
  on(canvas,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return
    if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(!e.repeat)guide();return}
    if(!keys.includes(e.code))return
    e.preventDefault()
    held.add(e.code)
    aim=null
  })
  on(canvas,'keyup',e=>held.delete(e.code))
  on(canvas,'blur',()=>held.clear())
  on(win,'blur',()=>held.clear())
  on(doc,'visibilitychange',()=>{held.clear();then=undefined})
  function ui(){
    const done=game.progress, waiting=game.me.lit>game.peer.lit, ended=done===blooms.length
    const msg=ended?'You lit the trail together!': waiting?
      'Your spark is in. Waiting for the other firefly.':
      (game.peer.lit>game.me.lit?'Your partner is waiting. ':'')+'You’re '+role+', in the white corners. Light flower '+(done+1)+'.'
    if(msg===lastStatus)return
    lastStatus=msg
    total.textContent=done+' / '+blooms.length+' lit'
    status.textContent=msg
    button.disabled=waiting||ended
    button.textContent=ended?'Trail complete':waiting?'Spark placed':'Fly to flower '+(done+1)
  }
  function animate(now){
    if(finished)return
    const dt=then==null?0:Math.min(.06,Math.max(0,(now-then)/1000))
    then=now
    const down=(a,b)=>Number(held.has(a)||held.has(b))
    let dx=down('ArrowRight','KeyD')-down('ArrowLeft','KeyA')
    let dy=down('ArrowDown','KeyS')-down('ArrowUp','KeyW')
    const me=game.me
    if(aim){dx=aim.x-me.x;dy=aim.y-me.y}
    const length=Math.hypot(dx,dy)
    if(length){
      const scale=aim?Math.min(1,dt*91/length):dt*91/length
      game.move(me.x+dx*scale,me.y+dy*scale)
      if(aim&&scale===1)aim=null
    }else{
      aim=null
      game.move(me.x,me.y)
    }
    for(const axis of ['x','y'])friend[axis]+=(game.peer[axis]-friend[axis])*(motion.matches?1:Math.min(1,dt*14))
    ui()
    paint(c,back,game,friend,host,aim,motion.matches?0:now/1000)
    const update=game.sample(now)
    if(update)send(update)
    if(!finished)frame=win.requestAnimationFrame(animate)
  }
  ui()
  frame=win.requestAnimationFrame(animate)
  return {
    receive(value){return !finished&&game.receive(value)},
    destroy(){
      if(finished)return
      finished=true
      win.cancelAnimationFrame(frame)
      controls.abort()
      held.clear()
      section.remove()
      back.width=back.height=canvas.width=canvas.height=0
    }
  }
}
