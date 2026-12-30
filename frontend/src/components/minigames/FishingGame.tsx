import {useRef,type MouseEvent} from 'react'
import {useTranslation} from 'react-i18next'
import type { PlayProps } from './PracticeArcade'

export default function FishingGame({card, locked, onPick, run}:PlayProps) {
  const {t}=useTranslation('common')
  const pond=useRef<HTMLDivElement>(null)
  const cast=useRef({x:50,y:50})
  function choose(event:MouseEvent<HTMLButtonElement>,index:number) {
    if (!pond.current || locked) return
    const rect=event.currentTarget.getBoundingClientRect(), area=pond.current.getBoundingClientRect()
    cast.current={x:(rect.left+rect.width/2-area.left)*100/area.width,y:(rect.top+rect.height/2-area.top)*100/area.height}
    onPick(index)
  }
  return <section>
    <p className="play-kicker">{t('playroom.fishing.prompt')}</p>
    <h2 className="play-ask">{card.prompt}</h2>
    <div className="play-pond" ref={pond}>
      <svg aria-hidden="true" viewBox="0 0 500 300" preserveAspectRatio="none" className="play-water">
        <path d="M-40 50Q120 0 230 55T550 35M-30 220Q150 130 280 205T550 175" stroke="#fff" strokeOpacity=".3" strokeWidth="3" fill="none"/>
        <path d="M37 60a34 34 0 1 1 14-12L29 37Z M445 242a30 30 0 1 1-12 12l24 5Z" fill="#55926a"/>
      </svg>
      {card.options.map((glyph,index)=><button className="play-fish" key={glyph} type="button"
        onClick={event=>choose(event,index)} disabled={locked} data-caught={run.feedback?.picked===index}
        aria-label={t('playroom.fishing.cast',{word:glyph})}>
        <svg viewBox="0 0 150 80" aria-hidden="true">
          <path d="M35 40Q9 9 2 17L10 40 2 65Q22 58 35 40M60 16Q50 -5 90 7L102 18M65 60Q48 89 95 71L105 60" fill="#ed6836"/>
          <path d="M22 40C53 -1 128 -3 145 40C128 83 53 80 22 40" fill="#fff4da" stroke="#fcb65c" strokeWidth="2"/>
          <path d="M37 29Q71 9 68 35T45 55ZM93 13Q120 10 133 24Q113 50 93 13M94 59Q98 42 125 60L112 66Z" fill="#ea580c"/>
          <circle cx="130" cy="37" r="4" fill="#472723"/>
        </svg><b lang="ja">{glyph}</b>
      </button>)}
      {run.feedback && run.feedback.picked>=0 && <div className="play-cast" style={{left:cast.current.x+'%',top:cast.current.y+'%'}}>
        <i/><i/><i/><i/><i/>
      </div>}
    </div>
    <p className="play-caption">{t('playroom.fishing.description')}</p>
  </section>
}
