import { flyingPosition, type Ninja, type SwipePoint } from '../../../../shared-games'

type Card = Ninja['entities'][number]
type Shard = { card: Card; x: number; y: number; born: number; power: number; direction: number; gain: number }
type Ember = {x: number; y: number; vx: number; vy: number; born: number}

function drawTile(ctx: CanvasRenderingContext2D, card: Card, w: number, h: number) {
  const width = card.width*w/100, height = card.height*h/100
  const wood = ctx.createLinearGradient(0,-height/2,0,height/2)
  wood.addColorStop(0,'#ffebbb'); wood.addColorStop(.68,'#ffd28e'); wood.addColorStop(1,'#cd8649')
  ctx.lineWidth = 2
  ctx.strokeStyle = '#834021'
  ctx.fillStyle = wood
  ctx.beginPath()
  ctx.roundRect(-width/2,-height/2,width,height,Math.min(10,height/4))
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#8d4126'
  for(const side of [-1,1]) ctx.fillRect(side*(width/2-5)-1,-height*.42,2,height*.84)
  ctx.fillStyle = '#3b1e12'
  ctx.font = `bold ${Math.min(height*.57,26)}px "Noto Sans JP", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(card.item.word,0,1,width-15)
}

/** The game clock also drives the canvas. A paused/hidden round consumes no animation frames. */
export class KatanaCanvas {
  private pieces: Shard[] = []
  private sparks: Ember[] = []
  private images = new Map<number,HTMLCanvasElement>()
  private width = 0
  private height = 0
  private ratio = 1
  readonly trail: SwipePoint[] = []

  resize(el: HTMLCanvasElement) {
    this.width = el.clientWidth
    this.height = el.clientHeight
    this.ratio = Math.min(2, window.devicePixelRatio || 1)
    el.width = Math.round(this.width*this.ratio)
    el.height = Math.round(this.height*this.ratio)
    this.images.clear()
  }

  hit(card:Card, time:number, points:SwipePoint[], gain:number) {
    const a = points[0], b = points[points.length-1]
    const dx = b.x-a.x, dy = b.y-a.y
    const {x,y} = flyingPosition(card,time)
    this.pieces.push({card,x,y,born:time,power:Math.min(2, Math.hypot(dx,dy)/20),direction:Math.atan2(dy,dx),gain})
    for(let i=0;i<14;i++){
      const angle = Math.random()*Math.PI*2, speed = 10+Math.random()*26
      this.sparks.push({x,y,born:time,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed-9})
    }
  }

  draw(el:HTMLCanvasElement, board:Ninja, reduced:boolean, combo:string) {
    const ctx=el.getContext('2d')
    const w=this.width, h=this.height, now=board.timeMs
    if(!ctx || !w || !h) return
    ctx.setTransform(this.ratio,0,0,this.ratio,0,0)
    ctx.clearRect(0,0,w,h)
    if(reduced){this.pieces=[];this.sparks=[]}
    this.pieces=this.pieces.filter(p=>now-p.born<670)
    this.sparks=this.sparks.filter(p=>now-p.born<410)
    const keep = new Set([...board.entities,...this.pieces.map(p=>p.card)].map(c=>c.id))
    for (const id of this.images.keys()) if(!keep.has(id)) this.images.delete(id)
    const paint=(card:Card)=>{
      const width = card.width*w/100, height=card.height*h/100
      let tile=this.images.get(card.id)
      if (!tile) {
        tile=document.createElement('canvas')
        tile.width=Math.ceil((width+4)*this.ratio)
        tile.height=Math.ceil((height+4)*this.ratio)
        const g=tile.getContext('2d')
        if(!g) return
        g.translate(tile.width/2,tile.height/2)
        g.scale(this.ratio,this.ratio)
        drawTile(g,card,w,h)
        this.images.set(card.id,tile)
      }
      ctx.drawImage(tile,-width/2-2,-height/2-2,width+4,height+4)
    }
    for (const card of board.entities) {
      const {x,y}=flyingPosition(card,now)
      ctx.save()
      ctx.translate(x*w/100,y*h/100)
      paint(card)
      ctx.restore()
    }
    for (const part of this.pieces) {
      const u=(now-part.born)/670, x=w*part.x/100, y=h*part.y/100
      const radius=Math.max(w,h)
      ctx.globalAlpha=1-u*u
      for(const sign of [-1,1]){
        ctx.save()
        ctx.translate(x+sign*(40+part.power*55)*u, y+(170*u-86)*u+sign*part.power*18*u)
        ctx.rotate(sign*u*(1.3+part.power))
        ctx.beginPath()
        ctx.rotate(part.direction)
        ctx.rect(-radius,sign===1?0:-radius,radius*2,radius)
        ctx.clip()
        ctx.rotate(-part.direction)
        paint(part.card)
        ctx.restore()
      }
      ctx.fillStyle=part.gain ? '#fff5b0' : '#ffb5aa'
      ctx.textAlign='center'
      ctx.font='900 22px system-ui'
      ctx.fillText(part.gain ? '+'+part.gain : '−1 ♥',Math.min(w-37,Math.max(x,37)),Math.max(34,y-70*u))
      if(part.gain && combo) {
        ctx.font='bold 15px system-ui'
        ctx.fillText(combo, Math.min(w-60,Math.max(x,60)),Math.max(54,y-70*u+20))
      }
    }
    for(const spark of this.sparks){
      const age=(now-spark.born)/410
      ctx.globalAlpha=1-age
      ctx.fillStyle='#ffdf93'
      ctx.fillRect(w*spark.x/100+spark.vx*age*2,h*spark.y/100+spark.vy*age*2+35*age*age,3,3)
    }
    ctx.globalAlpha=1
    while(this.trail.length && now-(this.trail[0].atMs ?? now)>175) this.trail.shift()
    ctx.save()
    ctx.lineCap='round'
    ctx.shadowColor='#ff862f'
    ctx.shadowBlur=reduced ? 0 : 14
    for(let i=1;i<this.trail.length;i++){
      const a=this.trail[i-1],b=this.trail[i]
      const alpha=Math.max(0,1-(now-(b.atMs ?? now))/175)
      ctx.beginPath()
      ctx.moveTo(a.x*w/100,a.y*h/100)
      ctx.lineTo(b.x*w/100,b.y*h/100)
      ctx.globalAlpha=alpha*.55
      ctx.lineWidth=8*alpha
      ctx.strokeStyle='#ff883c'
      ctx.stroke()
      ctx.globalAlpha=alpha
      ctx.lineWidth=3*alpha
      ctx.strokeStyle='white'
      ctx.stroke()
    }
    ctx.restore()
  }
}
