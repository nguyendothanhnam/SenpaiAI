import { useTranslation } from 'react-i18next'
import { finishLine } from '../../features/gameHub/practice'
import type { PlayProps } from './PracticeArcade'
import cat from '../../img/cat-logo.webp'

export default function CatRaceGame({run,card,locked,onPick}:PlayProps) {
  const {t}=useTranslation('common')
  return <section>
    <div className="play-track" aria-hidden="true">
      <div className="play-racer" style={{left:`${run.correct*100/finishLine}%`}}>
        <div key={run.question} className={run.feedback?.success ? 'play-boost' : ''}>
          <img src={cat} alt=""/><i/><i/>
          {run.feedback?.success && <b>{t('playroom.race.boost')}</b>}
        </div>
      </div>
    </div>
    <p className="play-kicker">{t(card.grammar ? 'playroom.race.grammar' : 'playroom.race.vocab')}</p>
    <h2 className="play-ask" lang="ja">{card.prompt}</h2>
    <div className="play-options">{card.options.map((option,index)=>
      <button key={option} type="button" disabled={locked} className="mg-btn" onClick={()=>onPick(index)}>
        <span className="mg-key">{index+1}</span>{option}
      </button>)}</div>
  </section>
}
