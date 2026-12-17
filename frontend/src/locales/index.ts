import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import ja from './ja.json'
import en from './en.json'
import ko from './ko.json'

void i18next.use(initReactI18next).init({
  resources: { ja: { translation: ja }, en: { translation: en }, ko: { translation: ko } },
  lng: localStorage.getItem('sentriva.language') || 'ja',
  fallbackLng: 'ja',
  interpolation: { escapeValue: false }
})
i18next.on('languageChanged', language => {
  document.documentElement.lang = language
  localStorage.setItem('sentriva.language', language)
})
