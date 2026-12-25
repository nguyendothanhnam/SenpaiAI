import { readFile } from 'node:fs/promises'
import { hasCorruptedTranslation } from './i18n-text-integrity.mjs'

const locales = new URL('../src/i18n/locales/', import.meta.url)
const namespaces = ['common', 'nav', 'auth', 'profile', 'settings', 'errors', 'grammar', 'placement', 'pets', 'web-wallet', 'study-home', 'admin-ai', 'payments']
const textIntegrityNamespaces = new Set(['placement', 'profile', 'errors', 'pets', 'web-wallet', 'study-home', 'admin-ai', 'payments'])
const placeholders = (value) => [...value.matchAll(/{{\s*([^}, ]+)(?:,[^}]+)?\s*}}/g)].map(match => match[1]).sort().join(',')
function flatten(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return child && typeof child === 'object' && !Array.isArray(child) ? flatten(child, path) : [[path, child]]
  })
}
let failed = false
for (const namespace of namespaces) {
  const vi = flatten(JSON.parse(await readFile(new URL(`vi/${namespace}.json`, locales), 'utf8')))
  const en = flatten(JSON.parse(await readFile(new URL(`en/${namespace}.json`, locales), 'utf8')))
  const viKeys = vi.map(([key]) => key).sort()
  const enKeys = en.map(([key]) => key).sort()
  if (JSON.stringify(viKeys) !== JSON.stringify(enKeys)) { failed = true; console.error(`${namespace}: locale keys differ`) }
  if (['pets', 'web-wallet', 'study-home', 'admin-ai', 'payments'].includes(namespace)) {
    const english = new Map(en)
    for (const [key, value] of vi) {
      const translated = english.get(key)
      if (typeof value === 'string' && typeof translated === 'string' && placeholders(value) !== placeholders(translated)) {
        failed = true
        console.error(`${namespace}.${key}: locale placeholders differ`)
      }
    }
  }
  for (const [locale, entries] of [['vi', vi], ['en', en]]) {
    const empty = entries.filter(([, value]) => typeof value !== 'string' || !value.trim()).map(([key]) => key)
    if (empty.length) { failed = true; console.error(`${locale}/${namespace}: empty values: ${empty.join(', ')}`) }
    const corrupted = textIntegrityNamespaces.has(namespace)
      ? entries.filter(([, value]) => typeof value === 'string' && hasCorruptedTranslation(value)).map(([key]) => key)
      : []
    if (corrupted.length) { failed = true; console.error(`${locale}/${namespace}: corrupted text: ${corrupted.join(', ')}`) }
  }
}
for (const language of ['vi', 'en']) {
  const readLocale = async (name) => JSON.parse(await readFile(new URL(`${language}/${name}.json`, locales), 'utf8'))
  const wallet = await readLocale('web-wallet')
  for (const [namespace, entries] of Object.entries(wallet)) {
    const base = new Map(flatten(await readLocale(namespace)))
    for (const [key] of flatten(entries)) {
      if (!(namespace === 'common' && key.startsWith('currency.')) && !base.has(key)) {
        failed = true
        console.error(`web-wallet/${language}: unknown override ${namespace}.${key}`)
      }
    }
  }
}
if (failed) process.exit(1)
console.log('i18n locale keys and values are valid.')
