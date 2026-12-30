import { useId } from 'react'
import { ArrowUpRight, Coins, Sparkles, Trophy, VolumeX } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import catImage from '../../img/cat-logo.webp'

export default function HeroBanner({ onPlay }: { onPlay: () => void }) {
  const { t } = useTranslation('common'), pattern = useId()
  return <section className="gh-hero gh-feature relative isolate overflow-hidden rounded-3xl px-6 py-5 text-[color:var(--text)] sm:px-9 sm:py-6">
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.04]" width="100%" height="100%"><defs><pattern id={pattern} width="80" height="40" patternUnits="userSpaceOnUse"><path d="M-40 40a40 40 0 0180 0 40 40 0 0180 0M-30 40a30 30 0 0160 0m20 0a30 30 0 0160 0M-20 40a20 20 0 0140 0m40 0a20 20 0 0140 0M-10 40a10 10 0 0120 0m60 0a10 10 0 0120 0" fill="none" stroke="currentColor" strokeWidth="1.5" /></pattern></defs><rect width="100%" height="100%" fill={`url(#${pattern})`} /></svg>
    <div className="relative grid items-center gap-6 md:grid-cols-[1.35fr_1fr]">
      <div>
        <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[color:var(--card)] text-[color:var(--text)] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] sm:text-xs"><Sparkles size={14} aria-hidden="true" />{t('arcade.featured')}</span>
        <h1 className="mt-5 max-w-xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl xl:text-[44px]">{t('arcade.heroTitle')}<span className="block gh-hero-accent">{t('arcade.heroAccent')}</span></h1>
        <p className="mt-4 max-w-md text-sm leading-6 text-[color:var(--text)]">{t('arcade.heroDescription')}</p>
        <button type="button" onClick={onPlay} className="gh-cta border border-[color:var(--primary)] mt-6 inline-flex flex-wrap min-h-[48px] items-center justify-center gap-3 rounded-full bg-[color:var(--accent)] px-6 py-3 text-sm font-extrabold text-[color:var(--text)] shadow-lg shadow-black/10 transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--primary)]"><span className="whitespace-nowrap">{t('arcade.heroPlay')}</span><span className="inline-flex items-center gap-1 whitespace-nowrap border-l border-current pl-3 text-xs"><Coins size={15} aria-hidden="true" />{t('arcade.heroReward')}</span><ArrowUpRight size={17} aria-hidden="true" /></button>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[color:var(--text)]"><span className="inline-flex items-center gap-1.5"><Trophy size={13} aria-hidden="true" />{t('arcade.localRecords')}</span><span className="inline-flex items-center gap-1.5"><VolumeX size={13} aria-hidden="true" />{t('arcade.noSound')}</span></div>
      </div>
      <div className="gh-scene relative mx-auto flex w-full max-w-[310px] flex-col items-center pb-1 md:pt-7">
        <div className="gh-speech relative z-10 self-end rounded-2xl rounded-bl-sm bg-[color:var(--card)] px-4 py-3 text-center text-sm font-semibold leading-5 text-[color:var(--text)] shadow-lg">{t('arcade.catMessage')}<span aria-hidden="true" className="absolute -bottom-2 left-7 h-4 w-4 rotate-45 bg-[color:var(--card)]" /></div>
        <div className="gh-cat-stage relative mt-4"><div aria-hidden="true" className="absolute inset-3 rounded-full border border-[color:var(--border)] bg-[color:var(--accent)]" /><span aria-hidden="true" className="gh-float absolute -left-7 top-12 -rotate-12 rounded-2xl border border-[color:var(--border)] bg-[color:var(--accent)] px-4 py-2 text-2xl font-bold">漢</span><span aria-hidden="true" className="gh-orbit-kana absolute -right-6 bottom-12 rotate-12 rounded-2xl bg-[color:var(--accent)] px-3 py-2 text-lg font-extrabold text-[color:var(--text)]">あ</span><img src={catImage} alt={t('arcade.mascotAlt')} className="gh-mascot relative z-10 h-44 w-44 object-contain sm:h-52 sm:w-52" width={224} height={224} /></div>
        <div aria-hidden="true" className="gh-shadow mt-1 h-3 w-32 rounded-full bg-black/10" />
      </div>
    </div>
  </section>
}
