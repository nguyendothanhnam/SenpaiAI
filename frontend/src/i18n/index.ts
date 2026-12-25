import i18n, { type ResourceLanguage } from 'i18next'
import paymentsVi from './locales/vi/payments.json'
import paymentsEn from './locales/en/payments.json'
import adminAiVi from './locales/vi/admin-ai.json'
import adminAiEn from './locales/en/admin-ai.json'
import placementVi from './locales/vi/placement.json'
import placementEn from './locales/en/placement.json'
import petsVi from './locales/vi/pets.json'
import petsEn from './locales/en/pets.json'
import walletVi from './locales/vi/web-wallet.json'
import walletEn from './locales/en/web-wallet.json'
import studyHomeVi from './locales/vi/study-home.json'
import studyHomeEn from './locales/en/study-home.json'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import commonVi from './locales/vi/common.json'
import navVi from './locales/vi/nav.json'
import authVi from './locales/vi/auth.json'
import profileVi from './locales/vi/profile.json'
import settingsVi from './locales/vi/settings.json'
import errorsVi from './locales/vi/errors.json'
import grammarVi from './locales/vi/grammar.json'
import dailyStatusVi from './locales/vi/daily-status.json'
import grammarStatusVi from './locales/vi/grammar-status.json'
import kanjiStatusVi from './locales/vi/kanji-status.json'
import commonEn from './locales/en/common.json'
import navEn from './locales/en/nav.json'
import authEn from './locales/en/auth.json'
import profileEn from './locales/en/profile.json'
import settingsEn from './locales/en/settings.json'
import errorsEn from './locales/en/errors.json'
import grammarEn from './locales/en/grammar.json'
import dailyStatusEn from './locales/en/daily-status.json'
import grammarStatusEn from './locales/en/grammar-status.json'
import kanjiStatusEn from './locales/en/kanji-status.json'

export const LANGUAGE_STORAGE_KEY = 'senpai-ai-language'
export const supportedLanguages = ['vi', 'en'] as const
export type AppLanguage = (typeof supportedLanguages)[number]
export const isAppLanguage = (value: unknown): value is AppLanguage =>
  typeof value === 'string' && supportedLanguages.includes(value as AppLanguage)

function withWebWallet(base: ResourceLanguage, copy: ResourceLanguage): ResourceLanguage {
  const result = { ...base }
  for (const [key, value] of Object.entries(copy)) {
    const current = base[key]
    result[key] = typeof value === 'object'
      ? withWebWallet(typeof current === 'object' ? current : {}, value)
      : value
  }
  return result
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      vi: withWebWallet({ payments: paymentsVi, adminAi: adminAiVi, studyHome: studyHomeVi, pets: petsVi, placement: placementVi, common: commonVi, nav: navVi, auth: authVi, profile: profileVi, settings: settingsVi, errors: errorsVi, grammar: grammarVi, dailyStatus: dailyStatusVi, grammarStatus: grammarStatusVi, kanjiStatus: kanjiStatusVi }, walletVi),
      en: withWebWallet({ payments: paymentsEn, adminAi: adminAiEn, studyHome: studyHomeEn, pets: petsEn, placement: placementEn, common: commonEn, nav: navEn, auth: authEn, profile: profileEn, settings: settingsEn, errors: errorsEn, grammar: grammarEn, dailyStatus: dailyStatusEn, grammarStatus: grammarStatusEn, kanjiStatus: kanjiStatusEn }, walletEn),
    },
    supportedLngs: [...supportedLanguages],
    fallbackLng: 'vi',
    defaultNS: 'common',
    ns: ['common', 'nav', 'auth', 'profile', 'settings', 'errors', 'grammar', 'dailyStatus', 'grammarStatus', 'kanjiStatus', 'placement', 'pets', 'studyHome', 'adminAi', 'payments'],
    load: 'languageOnly',
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      caches: ['localStorage'],
    },
    interpolation: { escapeValue: false },
    debug: import.meta.env.DEV,
    saveMissing: import.meta.env.DEV,
    missingKeyHandler: (_languages, namespace, key) => {
      if (import.meta.env.DEV) console.warn(`[i18n] Missing translation: ${namespace}:${key}`)
    },
  })

export default i18n
