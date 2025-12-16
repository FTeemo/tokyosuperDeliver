import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zh from './locales/zh.json';
import en from './locales/en.json';

// 默认语言，优先使用系统语言
const getSystemLanguage = () => {
  const lang = navigator.language || navigator.userLanguage;
  return lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';
};

const defaultLanguage = getSystemLanguage();

i18n
  .use(initReactI18next)
  .init({
    resources: {
      zh: {
        translation: zh
      },
      en: {
        translation: en
      }
    },
    lng: defaultLanguage,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false
    }
  });

export default i18n;