// A diagram. The characters and light paths are procedural, never session material.
export function showFlow(canvas,toggle) {
  const ctx=canvas.getContext('2d')
  const still=matchMedia('(prefers-reduced-motion: reduce)')
  let paused=still.matches, state='welcome', frame=0, start=0, elapsed=0
  const backdrop=document.createElement('canvas')
  const ink=backdrop.getContext('2d')
  const cyan='#49ebe9', pink='#ee77fa'
  const head=new Path2D('M-80 114 Q-30 94 -45 58 C-68 29 -77 13 -75 -21 C-73 -69 -33 -96 16 -88 C52 -83 66 -54 63 -30 Q60 -22 65 -13 L76 4 Q81 12 66 13 L62 21 Q66 26 59 29 Q64 32 58 37 Q56 40 57 47 Q57 61 30 57 Q15 57 18 76 Q20 94 49 109 L69 116 L-80 116Z')
  function drawBase(){
    const width=canvas.clientWidth
    const height=canvas.clientHeight
    if(!width||!height)return
    const dpr=Math.min(2,window.devicePixelRatio||1)
    backdrop.width=canvas.width=Math.round(width*dpr)
    backdrop.height=canvas.height=Math.round(height*dpr)
    let seed=60574
    const rng=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
    const w=canvas.width,h=canvas.height
    const scale=Math.min(h/268,w/770)
    const pos=w*(width<620?.2:.228)
    ink.fillStyle='#7e9fff'
    for(let i=0;i<600;i++){
      ink.globalAlpha=.08+rng()**5*.59
      ink.fillRect(rng()*w,rng()*h,dpr,dpr)
    }
    ink.globalAlpha=1
    for(const side of [-1,1]){
      const color=side===-1?cyan:pink
      const x=side===-1?pos:w-pos
      const y=h*.51
      ink.save()
      ink.translate(x,y)
      ink.scale(-side*scale,scale)
      const aura=ink.createRadialGradient(0,0,10,0,0,176)
      aura.addColorStop(0,color+'2a')
      aura.addColorStop(1,color+'00')
      ink.fillStyle=aura
      ink.fillRect(-180,-148,360,300)
      ink.font='7px monospace'
      for(let row=-15;row<=15;row++){
        for(let col=-56;col<12;col++){
          const i=col*6,j=row*7
          const k=rng()
          if(k>Math.max(.14,-i/350))continue
          ink.fillStyle=color
          ink.globalAlpha=rng()*.27
          ink.fillText(rng()<.51?'0':'1',i,j)
        }
      }
      ink.globalAlpha=1
      ink.save()
      ink.clip(head)
      const grad=ink.createLinearGradient(-80,-20,76,-20)
      grad.addColorStop(0,'#050819')
      grad.addColorStop(.88,color+'35')
      grad.addColorStop(1,color+'90')
      ink.fillStyle=grad
      ink.fillRect(-85,-100,175,218)
      ink.font='bold 7px monospace'
      ink.fillStyle=color
      for(let row=-14;row<=17;row++){
        for(let col=-17;col<=16;col++){
          const offset=Math.sin((row+col)*.4)
          ink.globalAlpha=Math.min(1,.1+rng()*.65+col*.017)
          ink.fillText(rng()<.5?'0':'1',col*5+offset,row*7)
        }
      }
      ink.globalAlpha=.32
      for(let i=0;i<22;i++){
        ink.beginPath()
        ink.moveTo(-90,rng()*134-77)
        ink.bezierCurveTo(-37,rng()*175-105,3,rng()*140-85,47,-21)
        ink.strokeStyle=color
        ink.lineWidth=.38
        ink.stroke()
      }
      ink.restore()
      ink.shadowColor=color
      ink.shadowBlur=8*scale
      ink.globalAlpha=.88
      ink.strokeStyle=color
      ink.lineWidth=1.35
      ink.stroke(head)
      ink.fillStyle='#fff'
      ink.beginPath()
      ink.moveTo(23,-20)
      ink.quadraticCurveTo(38,-30,52,-20)
      ink.quadraticCurveTo(38,-14,23,-20)
      ink.fill()
      ink.beginPath()
      ink.arc(41,-21,3,0,2*Math.PI)
      ink.fillStyle='#080e21'
      ink.fill()
      ink.restore()
    }
  }
  function paint(t){
    const w=canvas.width,h=canvas.height
    if(!w||!h)return
    ctx.clearRect(0,0,w,h)
    ctx.drawImage(backdrop,0,0)
    const scale=Math.min(h/268,w/770)
    const start=w*(canvas.clientWidth<620?.2:.228)+50*scale
    const end=w-start,line=h*.51-19.5*scale
    ctx.save()
    ctx.globalCompositeOperation='lighter'
    const grad=ctx.createLinearGradient(start,0,end,0)
    grad.addColorStop(0,cyan);grad.addColorStop(.47,'#779dff');grad.addColorStop(.54,'#ba94ff');grad.addColorStop(1,pink)
    ctx.strokeStyle=grad
    ctx.fillStyle=grad
    const setup=state==='setup'
    const y=(u,i)=>line+Math.sin(u*Math.PI)*(setup?-h*.20:0)+
      Math.sin(u*Math.PI*4+i*.71+t*.9)*Math.sin(Math.PI*u)*(i%11)*1.8*scale
    for(let i=0;i<32;i++){
      ctx.globalAlpha=i<2?.78:.13
      ctx.lineWidth=Math.max(.55,scale*(i<2?1:.47))
      ctx.beginPath()
      for(let j=0;j<=90;j++){
        const u=j/90
        ctx.lineTo(start+(end-start)*u,y(u,i))
      }
      ctx.stroke()
    }
    for(let i=0;i<88;i++){
      let u=(i*.61803+t*(.09+i%4*.018))%1
      if(i%2)u=1-u
      ctx.globalAlpha=.3+.42*(i%3)/2
      const x=start+(end-start)*u
      if(i%6===0){
        ctx.font='bold '+Math.max(8,9*scale)+'px monospace'
        ctx.fillText(i%4?'0':'1',x,y(u,i)+(i%4?30:-24)*scale)
      }else{
        ctx.fillRect(x,y(u,i),2.6*scale,1.25*scale)
      }
    }
    ctx.restore()
    ctx.save()
    ctx.translate(w/2,setup?line-h*.20:line)
    ctx.scale(scale,scale)
    ctx.shadowBlur=13*scale
    ctx.shadowColor='#7698ff'
    ctx.fillStyle='#090f29'
    ctx.strokeStyle='#d8e5ff'
    ctx.lineWidth=1.6
    ctx.beginPath()
    ctx.arc(0,0,19,0,Math.PI*2)
    ctx.fill();ctx.stroke()
    ctx.fillStyle='#ffd755'
    ctx.shadowBlur=0
    if(setup){
      for(const y of [-8,-1,6]){ctx.fillRect(-9,y,18,4);ctx.clearRect(4,y+1,2,2)}
    }else{
      ctx.fillRect(-8,-2,16,11)
      ctx.strokeStyle='#ffd755'
      ctx.lineWidth=3
      ctx.beginPath();ctx.arc(0,-2,5,Math.PI,Math.PI*2);ctx.stroke()
      ctx.fillStyle='#0e1633';ctx.fillRect(-1.4,1,2.8,5)
    }
    ctx.restore()
  }
  function animate(now){
    if(paused||document.hidden||canvas.closest('figure').hidden)return
    if(now-start>39){
      elapsed+=Math.min(80,now-start)/1000
      start=now
      paint(elapsed)
    }
    frame=requestAnimationFrame(animate)
  }
  function refresh(){
    cancelAnimationFrame(frame)
    if(canvas.closest('figure').hidden){toggle.hidden=true;return}
    toggle.hidden=false
    toggle.textContent=paused?'Play motion':'Pause motion'
    drawBase()
    paint(elapsed)
    start=performance.now()
    if(!paused)frame=requestAnimationFrame(animate)
  }
  new ResizeObserver(refresh).observe(canvas)
  toggle.onclick=()=>{paused=!paused;refresh()}
  document.addEventListener('visibilitychange',refresh)
  refresh()
  return {set(value){state=value;refresh()}}
}
