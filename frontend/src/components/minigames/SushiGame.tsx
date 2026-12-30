import {useTranslation} from 'react-i18next'
import { Minus, Plus, ChefHat } from 'lucide-react'
import {menu} from '../../features/gameHub/practice'
import type { PlayProps } from './PracticeArcade'

export default function SushiGame({card,run,locked,quantity,setAmount,onPick}:PlayProps) {
  const {t}=useTranslation('common')
  return <section className="play-kitchen">
    <div className="play-order"><ChefHat size={32} aria-hidden="true"/><h2 lang="ja">{card.prompt}</h2></div>
    <div className="play-counter">
      <button className="mg-btn" aria-label={t('playroom.sushi.fewer')} disabled={locked||quantity<=1}
        onClick={()=>setAmount(quantity-1)}><Minus size={17}/></button>
      <strong>{t('playroom.sushi.plates',{count:quantity})}</strong>
      <button className="mg-btn" aria-label={t('playroom.sushi.more')} disabled={locked||quantity>=5}
        onClick={()=>setAmount(quantity+1)}><Plus size={17}/></button>
    </div>
    <div className="play-options">
      {card.options.map((option,index)=>{
        const dish=menu.find(row=>row.name===option)!
        return <button type="button" className="mg-btn play-dish" disabled={locked} key={option}
          aria-label={t('playroom.sushi.serve',{count:quantity,name:option})}
          data-served={run.feedback?.picked===index} onClick={()=>onPick(index)}>
          <svg viewBox="0 0 140 83" aria-hidden="true">
            <ellipse cx="70" cy="57" rx="64" ry="22" fill="#354553" />
            <ellipse cx="70" cy="53" rx="62" ry="21" stroke="#fbb261" strokeWidth="3" fill="#667581"/>
            <rect x="26" y="26" width="88" height="37" rx="17" fill="#fffaf0"/>
            <path d="M16 43C8 3 118 -5 126 33Q129 55 95 44T16 43" fill={dish.color}/>
            <path d="M40 17L57 39M62 12L82 39M86 13L103 42" stroke={dish.lines} strokeWidth="6" strokeLinecap="round"/>
            {dish===menu[2] && <path d="M60 10H80V62H60Z" fill="#243b32"/>}
          </svg><span lang="ja">{option}</span>
        </button>
      })}
    </div>
  </section>
}
