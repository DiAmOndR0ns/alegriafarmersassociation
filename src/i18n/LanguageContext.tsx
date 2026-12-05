import React, { createContext, useContext } from 'react';

export type LanguageMode = 'en';

interface LanguageContextValue {
  language: LanguageMode;
  setLanguage: (mode: LanguageMode) => void;
  toggleLanguage: () => void;
  resetToDefault: () => void;
  isEnglish: true;
  t: (_unused: string, english: string) => string;
}

export const DEFAULT_LANGUAGE: LanguageMode = 'en';

const ENGLISH_CONTEXT: LanguageContextValue = {
  language: 'en',
  setLanguage: () => undefined,
  toggleLanguage: () => undefined,
  resetToDefault: () => undefined,
  isEnglish: true,
  t: (_unused: string, english?: string) => english ?? _unused,
};

const LanguageContext = createContext<LanguageContextValue>(ENGLISH_CONTEXT);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  return <LanguageContext.Provider value={ENGLISH_CONTEXT}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
