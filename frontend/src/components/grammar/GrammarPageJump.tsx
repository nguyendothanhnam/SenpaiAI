import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

/** The ellipsis doubles as a page field: Enter or leaving a valid field navigates. */
export default function GrammarPageJump({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  const { t } = useTranslation('common')
  const [value,setValue] = useState('')
  const target = Number(value)
  const valid = /^\d+$/.test(value) && Number.isInteger(target) && target >= 1 && target <= pages
  useEffect(()=>setValue(''),[page,pages])
  const go = () => { if(valid){onPage(target);setValue('')} }
  return <form className="grammar-page-jump" onSubmit={event=>{event.preventDefault();go()}}>
    <input type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" aria-label={t('grammarReview.pageInput')}
      title={t('grammarReview.pageRange',{pages})} placeholder="…" value={value} aria-invalid={!!value&&!valid}
      onChange={event=>setValue(event.target.value)} onBlur={go}/>
  </form>
}
