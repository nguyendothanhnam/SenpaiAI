import { shopCopy, shopImage } from '../services/api'
import { ShopPicture } from '../components/ShopPreview'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { BellRing, BookOpen, Check, ExternalLink, Image as ImageIcon, Info, Languages, Layers, Lock, Monitor, Moon, Palette, ShoppingBag, SlidersHorizontal, Sun } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../themes/ThemeProvider'
import { ThemeMode, themeBackgrounds, themes } from '../themes/themes'
import { isBackgroundUnlocked, isThemeUnlocked } from '../themes/themeAccess'
import { useRewardsShop } from '../services/rewards'
import { useAuth } from '../services/auth'
import RemindersSettings from './RemindersSettings'
import './settings.css'

const tabs = [
  { key: 'appearance', label: 'title', path: '/settings', icon: Palette },
  { key: 'reminders', label: 'reminderTab', path: '/settings/reminders', icon: BellRing },
  { key: 'about', label: 'aboutTab', path: '/settings#about', icon: Info },
] as const

export default function Settings() {
  const { t } = useTranslation('settings')
  const { pathname, hash } = useLocation()
  const navigate = useNavigate()
  const active = /\/reminders\/?$/.test(pathname) ? 'reminders' : hash === '#about' ? 'about' : 'appearance'
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  // Mount reminders on first visit so switching tabs keeps an unsaved schedule.
  const [openedReminders, setOpenedReminders] = useState(false)
  useEffect(() => {
    if (active === 'reminders') setOpenedReminders(true)
  }, [active])

  function navigateTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const target = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    tabRefs.current[target]?.focus()
    navigate(tabs[target].path)
  }

  return <div className="settings-page mx-auto max-w-5xl space-y-4">
    <header className="settings-header rounded-2xl border border-slate-100 bg-white/85 p-4 backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/90">
      <h1 className="font-heading text-2xl font-bold tracking-tight">{t('pageTitle')}</h1>
      <div className="settings-tabs mt-3 grid grid-cols-3" role="tablist" aria-label={t('pageTitle')}>
        {tabs.map(({ key, label, path, icon: Icon }, index) => <button type="button" key={key}
          ref={element => { tabRefs.current[index] = element }} role="tab" id={'settings-tab-' + key}
          aria-controls={'settings-panel-' + key} aria-selected={active === key} tabIndex={active === key ? 0 : -1}
          onClick={() => { if (active !== key) navigate(path) }} onKeyDown={event => navigateTab(event, index)}>
          <Icon size={17} aria-hidden />{t(label)}
        </button>)}
      </div>
    </header>
    {tabs.map(({ key }) => <div key={key} role="tabpanel" tabIndex={0} id={'settings-panel-' + key}
      aria-labelledby={'settings-tab-' + key} hidden={active !== key}>
      {key === 'appearance' && <Appearance />}
      {key === 'reminders' && (openedReminders || active === key) && <RemindersSettings />}
      {key === 'about' && <VocabularySources />}
    </div>)}
  </div>
}

const muted = 'text-sm text-[color:var(--text-muted)]'

function Appearance() {
  const { t: s, i18n } = useTranslation('settings')
  const { t: c } = useTranslation('common')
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

  return <div className="space-y-4">
    <section className="settings-card settings-row">
      <h2 className="settings-heading"><SlidersHorizontal aria-hidden />{s('displayMode')}</h2>
      <div className="settings-modes" role="group" aria-label={s('displayMode')}>
        {modes.map(({ value, label, icon: Icon }) => <button key={value} type="button"
          onClick={() => setMode(value)} aria-pressed={mode === value}>
          <Icon aria-hidden size={16}/>{label}
        </button>)}
      </div>
    </section>

    <section className="settings-card">
      <div className="settings-row">
        <h2 className="settings-heading"><Layers aria-hidden />{s('themes')}</h2>
        <Link to="/shop" className="settings-action"><ShoppingBag size={15} aria-hidden />{s('themeShop')}</Link>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-4">
        {Object.values(themes).map((theme) => {
          const owned = isThemeUnlocked(theme.id)
          const listing = catalog?.themes.find(item => item.id === theme.id)
          if (!owned && (!listing || listing.for_sale === false)) return null
          const status = owned ? s(theme.id === 'classic' ? 'free' : 'unlocked')
            : listing?.price === 0 ? c('themeShop.claim') : s('locked', { points: listing?.price })
          const selected = themeId === theme.id
          return <button key={theme.id} type="button" className="settings-choice settings-theme"
            onClick={() => owned ? setTheme(theme.id) : locked()} aria-pressed={selected}>
            <span className="settings-preview">
              {theme.background.light
                ? <img src={theme.background.light} alt="" loading="lazy" />
                : <span className="block h-full" style={{ backgroundImage: theme.palettes.light.bgImage }} />}
              {selected && <span className="settings-check"><Check size={15} aria-hidden strokeWidth={3}/></span>}
            </span>
            <span className="settings-caption">
              <strong>{s(`catalog.${theme.id}.name`)}</strong>
              <span className="settings-status">{!owned && <Lock size={13} aria-hidden/>}{status}</span>
              <span className="settings-theme-description">{s(`catalog.${theme.id}.description`)}</span>
            </span>
          </button>
        })}
      </div>
    </section>

    <section className="settings-card">
      <div className="settings-row">
        <h2 className="settings-heading"><ImageIcon aria-hidden />{s('backgrounds')}</h2>
        <button type="button" className="settings-action" onClick={() => setBackground(null)} aria-pressed={!backgroundId}>
          {s('defaultBackground')}
        </button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[...themeBackgrounds, ...(catalog?.backgrounds ?? []).filter(entry => !!entry.image_key)
          .map(entry => ({ id: entry.id, image: shopImage(entry.image_key) || '' }))].map((background) => {
          const selected = backgroundId ? backgroundId === background.id : defaultBackground === background.image
          const owned = isBackgroundUnlocked(background.id)
          const listing = catalog?.backgrounds.find(item => item.id === background.id)
          if (!owned && (!listing || listing.for_sale === false)) return null
          const status = owned ? s('unlocked')
            : listing?.price === 0 ? c('themeShop.claim') : s('locked', { points: listing?.price })
          return <button key={background.id} type="button" className="settings-choice settings-wallpaper"
            onClick={() => owned ? setBackground(background.id) : locked()} aria-pressed={selected}>
            <span className="settings-preview">
              <ShopPicture src={background.image} alt="" loading="lazy" />
              <span className="settings-badge" data-owned={owned}>
                {selected ? <Check size={13} aria-hidden /> : !owned && <Lock size={12} aria-hidden />}
                {selected ? s('inUse') : status}
              </span>
            </span>
            <strong className="settings-caption">{(listing && shopCopy(listing, i18n.language)?.name) || s(`catalog.backgrounds.${background.id}`)}</strong>
          </button>
        })}
      </div>
    </section>
  </div>
}

function VocabularySources() {
  const { t } = useTranslation('common')
  return <section className="settings-card space-y-4">
    <h2 className="settings-heading"><BookOpen aria-hidden />{t('dictionaryData.creditsTitle')}</h2>
    <p className="max-w-3xl leading-relaxed">{t('dictionaryData.credits')}</p>
    <p className={muted}>{t('dictionaryData.communityLevels')}</p>
    <div className="settings-notes">
      <p><Languages size={18} aria-hidden />{t('dictionaryData.englishFallback')}</p>
      <p><Info size={18} aria-hidden />{t('dictionaryData.automaticMeaning')}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <a className="settings-action" href="https://github.com/evanclan/OpenJLPT" target="_blank" rel="noreferrer">
        {t('dictionaryData.sourceLink')} <ExternalLink size={14} aria-hidden />
      </a>
      <a className="settings-action" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
        {t('dictionaryData.licenseLink')} <ExternalLink size={14} aria-hidden />
      </a>
    </div>
  </section>
}
