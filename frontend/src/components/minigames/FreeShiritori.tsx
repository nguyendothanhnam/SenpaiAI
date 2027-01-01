import { ArcadeBar } from './ArcadeShell'
import GameGuide from '../gameHub/GameGuide'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { BookOpen, Bot, Coins, Lightbulb, Send, Timer } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from 'react-query'
import type { Level } from '../../../../shared-games'
import {
  DIFFICULTIES, errorCode, secondsRemaining, shiritoriApi, syncDelay, useShiritoriCatalog, useShiritoriPreference,
  type Difficulty, type Mode, type ShiritoriAction, type ShiritoriMatch, type ShiritoriWord,
} from '../../services/shiritori'
import './minigames.css'
import './freeShiritori.css'

function WordDetails({ word }: { word: ShiritoriWord }) {
  const { t, i18n } = useTranslation('common')
  const meaning = i18n.language.startsWith('vi')
    ? word.meaning_vi || word.meaning_en : word.meaning_en || word.meaning_vi
  return <>
    <strong className="shiritori-word" lang="ja">{word.word}</strong>
    <dl className="shiritori-def">
      <div><dt>{t('freeShiritori.reading')}</dt><dd lang="ja">{word.reading}</dd></div>
      <div><dt>{t('freeShiritori.meaning')}</dt><dd>{meaning || t('freeShiritori.noMeaning')}</dd></div>
    </dl>
    {!word.verified && <small className="shiritori-provisional">{t('freeShiritori.unverified')}</small>}
  </>
}

function Lookup({ match, onReview, busy }: {
  match: ShiritoriMatch
  onReview: (id: string) => void
  busy: boolean
}) {
  const { t } = useTranslation('common')
  const [word, setWord] = useState('')
  const [items, setItems] = useState<ShiritoriWord[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const restricted = match.mode === 'rewarded' && match.phase !== 'finished'
  const last = match.moves[match.moves.length - 1]
  const search = async (event: FormEvent) => {
    event.preventDefault()
    const query = word.trim().normalize('NFKC')
    if (!query || loading) return
    setLoading(true)
    setFailed(false)
    try {
      if (restricted) {
        setItems(match.moves.filter(move => [move.word, move.reading, move.meaning_vi, move.meaning_en]
          .some(value => value?.normalize('NFKC').toLowerCase().includes(query.toLowerCase()))))
      } else {
        const result = await shiritoriApi.lookup(match.id, query)
        setItems(result.items)
      }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  return <aside className="shiritori-reference">
    {last && <section className="shiritori-reference-card" aria-labelledby="shiritori-last-title">
      <h2 id="shiritori-last-title">{t('freeShiritori.latest')}</h2>
      <WordDetails word={last} />
      {last.verified && <button className="shiritori-text-button" type="button" disabled={busy} onClick={() => onReview(last.id)}>
        {t('freeShiritori.saveReview')}
      </button>}
    </section>}
    <details className="shiritori-reference-card">
      <summary><BookOpen size={17} aria-hidden="true" />{t('freeShiritori.lookup')}</summary>
      <p className="mg-muted">{t(restricted ? 'freeShiritori.lookupHistory' : 'freeShiritori.lookupDictionary')}</p>
      <form className="shiritori-lookup-form" onSubmit={search}>
        <label className="sr-only" htmlFor="shiritori-lookup">{t('freeShiritori.lookupWord')}</label>
        <input id="shiritori-lookup" className="mg-input" type="search" maxLength={40} value={word} onChange={event => setWord(event.target.value)} />
        <button type="submit" className="mg-btn" disabled={!word.trim() || loading}>{t('freeShiritori.search')}</button>
      </form>
      <div aria-live="polite">
        {loading && <p>{t('freeShiritori.loading')}</p>}
        {failed && <p>{t('freeShiritori.messages.network')}</p>}
        {items?.length === 0 && !loading && <p>{t('freeShiritori.noResults')}</p>}
      </div>
      {!!items?.length && <ul className="shiritori-results">
        {items.map(item => <li key={item.id}>
          <WordDetails word={item} />
          {item.verified && match.moves.some(move => move.id === item.id) &&
            <button className="shiritori-text-button" type="button" disabled={busy} onClick={() => onReview(item.id)}>{t('freeShiritori.saveReview')}</button>}
        </li>)}
      </ul>}
    </details>
  </aside>
}

function rememberedMatch(account: number, id?: string | null) {
  const key = `senpaiai:shiritori-match:${account}`
  try {
    if (id === null) sessionStorage.removeItem(key)
    else if (id) sessionStorage.setItem(key, id)
    else return sessionStorage.getItem(key)
  } catch { /* The server's active-match endpoint still supports reloads. */ }
  return null
}

export default function FreeShiritori({ account }: { account: number }) {
  const { t } = useTranslation('common')
  const cache = useQueryClient()
  const catalog = useShiritoriCatalog(account)
  const [enabled, setEnabled] = useShiritoriPreference(account)
  const [level, setLevel] = useState<Level>('N5')
  const [difficulty, setDifficulty] = useState<Difficulty>('normal')
  const [mode, setMode] = useState<Mode>('rewarded')
  const [match, setMatch] = useState<ShiritoriMatch | null>(null)
  const [initializing, setInitializing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [action, setAction] = useState<ShiritoriAction | null>(null)
  const [text, setText] = useState('')
  const [choiceInput, setChoiceInput] = useState('')
  const [now, setNow] = useState(0)
  const sampledAt = useRef(0)
  const latest = useRef<ShiritoriMatch | null>(null)
  const running = useRef(false)
  const composing = useRef(false)
  const [help, setHelp] = useState(false)
  const closeHelp = useCallback(() => setHelp(false), [])
  const imeTimer = useRef<number>()
  useEffect(() => () => window.clearTimeout(imeTimer.current), [])
  const imeEnter = useRef(false)
  const chain = useRef<HTMLOListElement>(null)
  const firstChoice = useRef<HTMLButtonElement>(null)

  const apply = useCallback((next: ShiritoriMatch) => {
    if (latest.current?.id === next.id && latest.current.server_time > next.server_time) return
    sampledAt.current = performance.now()
    latest.current = next
    setNow(sampledAt.current)
    setMatch(next)
    rememberedMatch(account, next.id)
  }, [account])

  const recover = useCallback(async () => {
    setProblem('')
    try {
      let restored = await shiritoriApi.active()
      const previous = rememberedMatch(account)
      if (!restored && previous) {
        try { restored = await shiritoriApi.read(previous) } catch (error) {
          if (errorCode(error) !== 'shiritori_match_not_found') throw error
          rememberedMatch(account, null)
        }
      }
      if (restored) {
        apply(restored)
        setAction(restored.last_issue)
        setChoiceInput(restored.last_issue?.input ?? '')
      }
    } catch (error) {
      setProblem(errorCode(error))
    } finally {
      setInitializing(false)
    }
  }, [account, apply])
  useEffect(() => { void recover() }, [recover])

  const refresh = useCallback(async (id: string) => {
    if (running.current) return
    try {
      const next = await shiritoriApi.read(id)
      if (latest.current?.id === id) {
        apply(next)
        setProblem('')
      }
    } catch (error) {
      if (latest.current?.id === id) setProblem(errorCode(error))
    }
  }, [apply])

  useEffect(() => {
    if (!match || match.phase === 'finished') return
    const tick = window.setInterval(() => setNow(performance.now()), 250)
    const sync = window.setTimeout(() => { void refresh(match.id) }, syncDelay(match))
    const onFocus = () => { void refresh(match.id) }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(sync)
      window.removeEventListener('focus', onFocus)
    }
  }, [match, refresh, busy])

  const moveCount = match?.moves.length
  useEffect(() => { if (chain.current) chain.current.scrollTop = chain.current.scrollHeight }, [moveCount])
  useEffect(() => { if (action?.choices?.length) firstChoice.current?.focus() }, [action?.choices])

  const execute = async (work: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setProblem('')
    try {
      await work()
    } catch (error) {
      const code = errorCode(error)
      if (code === 'shiritori_match_active') await recover()
      else setProblem(code)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  const practiceAvailable = !!catalog.data?.practice_model_check_available
  const activeMode = practiceAvailable ? mode : 'rewarded'
  const levelInfo = catalog.data?.levels.find(entry => entry.level === level)
  const canStart = enabled && catalog.data?.enabled && levelInfo?.unlocked && levelInfo.available && !busy && !initializing
  const start = (event: FormEvent) => {
    event.preventDefault()
    if (!canStart) return
    void execute(async () => {
      apply(await shiritoriApi.start({ level, difficulty, mode: activeMode }))
      setAction(null)
      setText('')
    })
  }
  const act = (operation: 'turns' | 'hint' | 'check-word' | 'review' | 'quit', body: object,
    submitted = '') => {
    if (!match) return
    void execute(async () => {
      const result = await shiritoriApi.act(match.id, operation, body)
      apply(result.match)
      if (operation === 'check-word' && result.action.code === 'model_unavailable') {
        void cache.invalidateQueries(['shiritoriCatalog', account])
      }
      if (['review', 'hint', 'turns'].includes(operation)) {
        void cache.invalidateQueries(['gameReview', account])
        void cache.invalidateQueries(['learning', account])
      }
      if (result.match.phase === 'finished' && result.match.reward) {
        void cache.invalidateQueries(['minigame-coins', account])
        void cache.invalidateQueries(['rewards'])
      }
      if (operation === 'turns' && result.action.accepted) setText('')
      if (submitted) setChoiceInput(submitted)
      setAction(result.action)
    })
  }
  const remaining = match ? secondsRemaining(match, sampledAt.current, now) : 0
  const playReady = match?.phase === 'player' && remaining > 0 && !busy && catalog.data?.enabled !== false
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (playReady && match && text.trim() && !composing.current && !imeEnter.current) {
      act('turns', { turn: match.turn, word: text.trim() }, text.trim())
    }
  }
  const reset = () => {
    latest.current = null
    setMatch(null)
    setAction(null)
    setText('')
    setProblem('')
    rememberedMatch(account, null)
  }
  const message = (code: string) => t(`freeShiritori.messages.${code}`, { defaultValue: t('freeShiritori.messages.network') })
  const options = action?.choices ?? (action?.code === 'model_unverified' && action.word ? [action.word] : [])

  return <div className="mg-shell shiritori-shell">
    <ArcadeBar title={t('freeShiritori.title')} badge={match ? t('playroom.links',{count:match.moves.length}) : t('playroom.server')}
      help={()=>setHelp(true)}/>
    {help && <GameGuide gameId="shiritori-free" name={t('freeShiritori.title')} onClose={closeHelp}/>}
    {!match && <p className="mg-muted">{t('freeShiritori.description')}</p>}
    {(initializing || catalog.isLoading) && !match && <p role="status">{t('freeShiritori.loading')}</p>}
    {problem && <div className="mg-alert" role="alert">
      {message(problem)} <button type="button" className="shiritori-text-button" onClick={() => {
        if (match) void refresh(match.id)
        else { void catalog.refetch(); void recover() }
      }}>{t('freeShiritori.retry')}</button>
    </div>}
    {!match && !initializing && !catalog.isLoading && <section className="mg-panel">
      {catalog.isError || catalog.data?.enabled === false ? <div role="status">
        <p>{t('freeShiritori.unavailable')}</p>
        {catalog.isError && <button className="shiritori-text-button" type="button" onClick={() => void catalog.refetch()}>{t('freeShiritori.retry')}</button>}
      </div>
        : !enabled ? <button className="mg-btn" type="button" onClick={() => setEnabled(true)}>{t('freeShiritori.enable')}</button>
        : <form onSubmit={start}>
          <h2>{t('freeShiritori.setup')}</h2>
          <div className="mg-setup">
            <label className="mg-field">{t('freeShiritori.level')}
              <select value={level} onChange={event => setLevel(event.target.value as Level)}>
                {catalog.data?.levels.map(item => <option key={item.level} value={item.level} disabled={!item.unlocked}>
                  {item.unlocked ? item.level : t('freeShiritori.lockedLevel', { level: item.level })}
                </option>)}
              </select>
            </label>
            <label className="mg-field">{t('freeShiritori.difficulty')}
              <select value={difficulty} onChange={event => setDifficulty(event.target.value as Difficulty)}>
                {DIFFICULTIES.map(item => <option key={item} value={item}>{t(`freeShiritori.difficulties.${item}`)}</option>)}
              </select>
            </label>
            {practiceAvailable && <label className="mg-field">{t('freeShiritori.mode')}
              <select value={mode} onChange={event => setMode(event.target.value as Mode)}>
                {(['rewarded', 'practice'] as const).map(item => <option key={item} value={item}>{t(`freeShiritori.modes.${item}`)}</option>)}
              </select>
            </label>}
          </div>
          {levelInfo?.unlocked && levelInfo.exact_entries === 0 && <p className="mg-muted">{t('freeShiritori.lowerDictionary', { level })}</p>}
          {levelInfo?.unlocked && !levelInfo.available && <p role="status">{message('shiritori_dictionary_insufficient')}</p>}
          <button className="mg-btn mg-btn-primary" type="submit" disabled={!canStart}>{t(busy ? 'freeShiritori.loading' : 'freeShiritori.start')}</button>
        </form>}
    </section>}
    {match && <div className="shiritori-layout">
      <section className="shiritori-board" aria-label={t('freeShiritori.chain')}>
        <header className="shiritori-board-header">
          <span>{match.level} · {t(`freeShiritori.difficulties.${match.difficulty}`)} · {t(`freeShiritori.modes.${match.mode}`)}</span>
          {match.phase === 'player' && <span className="shiritori-clock" role="timer" aria-label={t('freeShiritori.timer', { count: remaining })}><Timer size={19} aria-hidden="true" />{t('freeShiritori.seconds', { count: remaining })}</span>}
        </header>
        {catalog.data?.enabled === false && match.phase !== 'finished' &&
          <p className="shiritori-feedback" role="status">{message('shiritori_disabled')}</p>}
        <ol className="shiritori-chain" ref={chain} aria-label={t('freeShiritori.chain')} aria-live="polite" aria-relevant="additions">
          {match.moves.map(move => <li key={move.id} className={`shiritori-message shiritori-message-${move.actor}`}>
            <span className="shiritori-speaker">{move.actor === 'ai' && <Bot size={16} aria-hidden="true" />}{t(`freeShiritori.actors.${move.actor}`)}</span>
            <div className="shiritori-bubble"><strong className="shiritori-word" lang="ja">{move.word}</strong>
              <span className="shiritori-reading" lang="ja">{move.reading}</span>
              {!move.verified && <small className="shiritori-provisional">{t('freeShiritori.unverified')}</small>}
            </div>
          </li>)}
        </ol>
        {match.phase === 'finished' ? <section className="shiritori-composer" aria-labelledby="shiritori-finish">
          <h2 id="shiritori-finish">{t(`freeShiritori.outcomes.${match.outcome}`, { defaultValue: t('freeShiritori.finished') })}</h2>
          <p>{t('freeShiritori.longest', { count: match.longest_chain })}</p>
          <p className="shiritori-clock"><Coins size={19} aria-hidden="true" />{t('freeShiritori.coins', { count: match.reward?.coins ?? 0 })}</p>
          {match.reward?.status && <p className="mg-muted">{t(`freeShiritori.rewards.${match.reward.status}`)}</p>}
          <button className="mg-btn mg-btn-primary" type="button" onClick={reset}>{t('freeShiritori.again')}</button>
        </section> : <section className="shiritori-composer">
          <div className="shiritori-turn" role="status">
            {match.required_kana ? <>{t('freeShiritori.required')} <mark lang="ja">{match.required_kana}</mark></>
              : t('freeShiritori.thinking')}
          </div>
          <form className="shiritori-entry" onSubmit={submit}>
            <label htmlFor="shiritori-entry" className="sr-only">{t('freeShiritori.entry')}</label>
            <input id="shiritori-entry" className="mg-input" maxLength={100} value={text} autoComplete="off" lang="ja"
              onChange={event => setText(event.target.value)} onCompositionStart={() => { composing.current = true }}
              onCompositionEnd={() => { composing.current = false }}
              onKeyDown={event => {
                imeEnter.current = event.key === 'Enter' && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229)
                if (imeEnter.current) {
                  window.clearTimeout(imeTimer.current)
                  imeTimer.current = window.setTimeout(() => { imeEnter.current = false }, 0)
                }
              }} placeholder={t('freeShiritori.placeholder')} />
            <button className="mg-btn mg-btn-primary" type="submit" disabled={!playReady || !text.trim()}><Send size={17} aria-hidden="true" />{t('freeShiritori.send')}</button>
          </form>
          {action && action.code !== 'accepted' && <div className="shiritori-feedback" aria-live="polite">
            <p>{message(action.code)}</p>
            {action.word && action.code !== 'model_unverified' && <WordDetails word={action.word} />}
            {action.suggestions?.map(word => <WordDetails key={word.id} word={word} />)}
            {action.code === 'not_in_dictionary' && match.model_check_available && <button type="button" className="mg-btn"
              disabled={!playReady || !choiceInput} onClick={() => act('check-word', { turn: match.turn, word: choiceInput }, choiceInput)}>
              {t('freeShiritori.checkAi')}
            </button>}
          </div>}
          {!!options.length && <fieldset className="shiritori-choices">
            <legend>{t('freeShiritori.confirmReading')}</legend>
            {options.map((option, index) => <button key={option.id} ref={index === 0 ? firstChoice : undefined} type="button"
              className="mg-btn" disabled={!playReady} onClick={() => act('turns', {
                turn: match.turn, word: choiceInput, choice_id: option.id,
              }, choiceInput)}><span lang="ja">{option.word}（{option.reading}）</span>{option.level && <small>{option.level}</small>}</button>)}
            {action?.has_more && <p>{t('freeShiritori.moreChoices')}</p>}
          </fieldset>}
          <div className="shiritori-tools">
            <button className="mg-btn" type="button" disabled={!playReady || !match.hints_remaining}
              onClick={() => act('hint', { turn: match.turn })}><Lightbulb size={17} aria-hidden="true" />{t('freeShiritori.hint', { count: match.hints_remaining })}</button>
            <button className="shiritori-text-button" type="button" disabled={busy} onClick={() => act('quit', {})}>{t('freeShiritori.quit')}</button>
          </div>
        </section>}
        {match.phase === 'finished' && action?.code === 'review_saved' && <p className="shiritori-feedback" role="status">{message(action.code)}</p>}
      </section>
      <Lookup key={match.id} match={match} busy={busy} onReview={id => act('review', { word_id: id })} />
    </div>}
  </div>
}
