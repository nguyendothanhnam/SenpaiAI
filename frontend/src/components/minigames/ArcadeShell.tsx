import { ArrowLeft, BookOpen, Clock3, Flame, Heart, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import './arcade.css'

export function ArcadeBar({ title, badge, help, children }: {
  title: string; badge: ReactNode; help: () => void; children?: ReactNode
}) {
  const { t } = useTranslation('common')
  return <header className="play-bar">
    <Link to="/games" aria-label={t('minigames.back')} title={t('minigames.back')}>
      <ArrowLeft size={17} /><span>{t('minigames.back')}</span>
    </Link>
    <div className="play-name"><h1>{title}</h1><span>{badge}</span>{children}</div>
    <button type="button" onClick={help} aria-label={t('gameHelp.open',{game:title})} title={t('gameHelp.title')}>
      <BookOpen size={18}/><span>{t('gameHelp.title')}</span>
    </button>
  </header>
}

export function ArcadeHUD({score, lives, chain, ms, controls, remaining = false}: {
  score: number; lives: number; chain: number; ms: number; controls: ReactNode; remaining?: boolean
}) {
  const {t,i18n} = useTranslation('common')
  const seconds = Math.max(0, remaining ? Math.ceil(ms/1000) : Math.floor(ms/1000))
  const clock = [Math.floor(seconds/60),seconds%60].map(value => String(value).padStart(2,'0')).join(':')
  return <div className="play-hud">
    <span><Star size={16}/><small>{t('minigames.score')}</small>{score.toLocaleString(i18n.language)}</span>
    <span><Heart size={16} fill="currentColor" aria-label={t('minigames.lives')}/><small>{t('minigames.lives')}</small>{lives}</span>
    <span key={chain} className={chain > 1 ? 'play-chain' : ''}><Flame size={16}/>{t('playroom.combo',{count:chain})}</span>
    <span role="timer" aria-label={t('playroom.time')}><Clock3 size={16}/>{clock}</span>
    <div className="play-controls">{controls}</div>
  </div>
}
