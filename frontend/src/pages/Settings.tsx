import { BellRing, Lock, Moon, Monitor, PawPrint, Sun } from 'lucide-react'
import { PlacementEntry } from '../components/placement/PlacementEntry'
import toast from 'react-hot-toast'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { useTheme } from '../themes/ThemeProvider'
import { ThemeMode, themeBackgrounds, themes } from '../themes/themes'
import { isBackgroundUnlocked, isThemeUnlocked } from '../themes/themeAccess'
import { useRewardsShop } from '../services/rewards'
import { useAuth } from '../services/auth'

export default function Settings() {
  const { t: s } = useTranslation('settings')
  const { t: c } = useTranslation('common')
  const { t: pet } = useTranslation('pets')
  const { mode, resolvedMode, themeId, backgroundId, setMode, setTheme, setBackground } = useTheme()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { data: catalog } = useRewardsShop(user?.id)
  const activeTheme = themes[themeId]
  const defaultBackground = activeTheme.background[resolvedMode]
  const modes: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: c('light'), icon: Sun }, { value: 'dark', label: c('dark'), icon: Moon }, { value: 'system', label: c('system'), icon: Monitor },
  ]
  const locked = () => { toast(s('lockedMessage')); navigate('/shop') }

  return <section className="mx-auto max-w-4xl space-y-8 text-[color:var(--text)]">
    <PlacementEntry />
    <header><h1 className="font-heading text-3xl font-bold">{s('title')}</h1><p className="mt-2 text-sm text-[color:var(--text-muted)]">{s('description')}</p></header>
    <Link to="/pets" className="theme-card flex items-center justify-between gap-4 p-5 focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]">
      <span><span className="block font-semibold">{pet('manage')}</span><span className="mt-1 block text-sm text-[color:var(--text-muted)]">{pet('manageHelp')}</span></span>
      <PawPrint aria-hidden="true" className="h-5 w-5 shrink-0 text-[color:var(--primary)]" />
    </Link>
    <section className="theme-card space-y-3 p-6"><h2 className="text-lg font-semibold">{c('dictionaryData.creditsTitle')}</h2><p>{c('dictionaryData.credits')}</p><p className="text-sm text-[color:var(--text-muted)]">{c('dictionaryData.communityLevels')}</p><p className="text-sm text-[color:var(--text-muted)]">{c('dictionaryData.englishFallback')}</p><p className="text-sm text-[color:var(--text-muted)]">{c('dictionaryData.automaticMeaning')}</p><div className="flex flex-wrap gap-4"><a className="underline" href="https://github.com/evanclan/OpenJLPT" target="_blank" rel="noreferrer">{c('dictionaryData.sourceLink')}</a><a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">{c('dictionaryData.licenseLink')}</a></div></section>
    <Link to="/settings/reminders" className="theme-card flex items-center justify-between gap-4 p-5 transition hover:border-[color:var(--primary)]"><span><span className="block font-semibold">{s('remindersTitle')}</span><span className="mt-1 block text-sm text-[color:var(--text-muted)]">{s('remindersDescription')}</span></span><BellRing className="h-5 w-5 shrink-0 text-[color:var(--primary)]" /></Link>
    <section className="theme-card flex flex-wrap items-center justify-between gap-4 p-6"><div><h2 className="text-lg font-semibold">{s('languageTitle')}</h2><p className="mt-1 text-sm text-[color:var(--text-muted)]">{s('languageDescription')}</p></div><LanguageSwitcher /></section>
    <section className="theme-card p-6"><h2 className="text-lg font-semibold">{s('displayMode')}</h2><p className="mt-1 text-sm text-[color:var(--text-muted)]">{s('displayModeDescription')}</p><div className="mt-4 flex flex-wrap gap-3">{modes.map(({ value, label, icon: Icon }) => <button key={value} type="button" onClick={() => setMode(value)} aria-pressed={mode === value} className={`inline-flex items-center gap-2 rounded-pill border px-4 py-2 text-sm transition-colors ${mode === value ? 'border-[color:var(--primary)] bg-[color:var(--primary)] text-[color:var(--primary-contrast)]' : 'border-[color:var(--border)] bg-[color:var(--card)] hover:bg-[color:var(--accent)]'}`}><Icon className="h-4 w-4" />{label}</button>)}</div></section>
    <section><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">{s('themes')}</h2><p className="mt-1 text-sm text-[color:var(--text-muted)]">{s('themesDescription')}</p></div><Link to="/shop" className="text-sm font-semibold text-[color:var(--primary)] hover:underline">{s('themeShop')}</Link></div><div className="mt-4 grid gap-4 sm:grid-cols-2">{Object.values(themes).map((theme) => {
      const owned = isThemeUnlocked(theme.id)
      const listing = catalog?.themes.find(item => item.id === theme.id)
      if (!owned && (!listing || listing.for_sale === false)) return null
      const status = owned ? s(theme.id === 'classic' ? 'free' : 'unlocked')
        : listing?.price === 0 ? c('themeShop.claim') : s('locked', { points: listing?.price })
      return <button key={theme.id} type="button" onClick={() => owned ? setTheme(theme.id) : locked()} aria-pressed={themeId === theme.id} className={`theme-card overflow-hidden text-left transition-all ${!owned ? 'cursor-not-allowed opacity-70' : 'hover:-translate-y-0.5'} ${themeId === theme.id ? 'ring-2 ring-[color:var(--primary)]' : ''}`}>{theme.background.light ? <img src={theme.background.light} alt="" loading="lazy" className="h-28 w-full object-cover" /> : <div aria-hidden="true" className="h-28 w-full" style={{ backgroundImage: theme.palettes.light.bgImage }} />}<div className="p-4"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{s(`catalog.${theme.id}.name`)}</h3><span className="inline-flex items-center gap-1 text-xs text-[color:var(--text-muted)]">{!owned && <Lock aria-hidden="true" className="h-3.5 w-3.5" />}{status}</span></div><p className="mt-1 text-sm text-[color:var(--text-muted)]">{s(`catalog.${theme.id}.description`)}</p></div></button>})}</div></section>
    <section><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">{s('backgrounds')}</h2><p className="mt-1 text-sm text-[color:var(--text-muted)]">{s('backgroundsDescription')}</p></div><button type="button" onClick={() => setBackground(null)} aria-pressed={!backgroundId} className={`rounded-pill border px-4 py-2 text-sm font-semibold transition-colors ${!backgroundId ? 'border-[color:var(--primary)] bg-[color:var(--accent)] text-[color:var(--text)]' : 'border-[color:var(--border)] hover:bg-[color:var(--accent)]'}`}>{s('defaultBackground')}</button></div><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{themeBackgrounds.map((background) => {
      const selected = backgroundId ? backgroundId === background.id : defaultBackground === background.image
      const owned = isBackgroundUnlocked(background.id)
      const listing = catalog?.backgrounds.find(item => item.id === background.id)
      if (!owned && (!listing || listing.for_sale === false)) return null
      const status = owned ? s('unlocked')
        : listing?.price === 0 ? c('themeShop.claim') : s('locked', { points: listing?.price })
      return <button key={background.id} type="button" onClick={() => owned ? setBackground(background.id) : locked()} aria-pressed={selected} className={`theme-card overflow-hidden text-left transition-all ${!owned ? 'cursor-not-allowed opacity-70' : 'hover:-translate-y-0.5'} ${selected ? 'ring-2 ring-[color:var(--primary)]' : ''}`}><img src={background.image} alt="" loading="lazy" className="h-24 w-full object-cover sm:h-28" /><span className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium"><span>{s(`catalog.backgrounds.${background.id}`)}</span><span className="inline-flex shrink-0 items-center gap-1 text-xs text-[color:var(--text-muted)]">{!owned && <Lock aria-hidden="true" className="h-3.5 w-3.5" />}{status}</span></span></button>})}</div></section>
  </section>
}
