export interface LanguageCatalogEntry {
  code: string;
  englishName: string;
  nativeName: string;
}

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  label: string;
}

const RECENT_LANGUAGES_STORAGE_KEY = 'solarium:recent-languages';
const MAX_RECENT_LANGUAGES = 5;

/**
 * Curated ISO 639-1 language catalog covering major world and Fediverse languages.
 * English fallback names ensure readable labels even when `Intl.DisplayNames` is unavailable.
 */
export const ISO_639_1_LANGUAGES: readonly LanguageCatalogEntry[] = [
  { code: 'af', englishName: 'Afrikaans', nativeName: 'Afrikaans' },
  { code: 'sq', englishName: 'Albanian', nativeName: 'Shqip' },
  { code: 'am', englishName: 'Amharic', nativeName: 'አማርኛ' },
  { code: 'ar', englishName: 'Arabic', nativeName: 'العربية' },
  { code: 'hy', englishName: 'Armenian', nativeName: 'Հայերեն' },
  { code: 'az', englishName: 'Azerbaijani', nativeName: 'Azərbaycan' },
  { code: 'eu', englishName: 'Basque', nativeName: 'Euskara' },
  { code: 'be', englishName: 'Belarusian', nativeName: 'Беларуская' },
  { code: 'bn', englishName: 'Bengali', nativeName: 'বাংলা' },
  { code: 'bs', englishName: 'Bosnian', nativeName: 'Bosanski' },
  { code: 'bg', englishName: 'Bulgarian', nativeName: 'Български' },
  { code: 'ca', englishName: 'Catalan', nativeName: 'Català' },
  { code: 'zh', englishName: 'Chinese', nativeName: '中文' },
  { code: 'hr', englishName: 'Croatian', nativeName: 'Hrvatski' },
  { code: 'cs', englishName: 'Czech', nativeName: 'Čeština' },
  { code: 'da', englishName: 'Danish', nativeName: 'Dansk' },
  { code: 'nl', englishName: 'Dutch', nativeName: 'Nederlands' },
  { code: 'en', englishName: 'English', nativeName: 'English' },
  { code: 'eo', englishName: 'Esperanto', nativeName: 'Esperanto' },
  { code: 'et', englishName: 'Estonian', nativeName: 'Eesti' },
  { code: 'fi', englishName: 'Finnish', nativeName: 'Suomi' },
  { code: 'fr', englishName: 'French', nativeName: 'Français' },
  { code: 'gl', englishName: 'Galician', nativeName: 'Galego' },
  { code: 'ka', englishName: 'Georgian', nativeName: 'ქართული' },
  { code: 'de', englishName: 'German', nativeName: 'Deutsch' },
  { code: 'el', englishName: 'Greek', nativeName: 'Ελληνικά' },
  { code: 'gu', englishName: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'he', englishName: 'Hebrew', nativeName: 'עברית' },
  { code: 'hi', englishName: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'hu', englishName: 'Hungarian', nativeName: 'Magyar' },
  { code: 'is', englishName: 'Icelandic', nativeName: 'Íslenska' },
  { code: 'id', englishName: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'ga', englishName: 'Irish', nativeName: 'Gaeilge' },
  { code: 'it', englishName: 'Italian', nativeName: 'Italiano' },
  { code: 'ja', englishName: 'Japanese', nativeName: '日本語' },
  { code: 'kn', englishName: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'kk', englishName: 'Kazakh', nativeName: 'Қазақ тілі' },
  { code: 'km', englishName: 'Khmer', nativeName: 'ខ្មែរ' },
  { code: 'ko', englishName: 'Korean', nativeName: '한국어' },
  { code: 'ku', englishName: 'Kurdish', nativeName: 'Kurdî' },
  { code: 'lo', englishName: 'Lao', nativeName: 'ລາວ' },
  { code: 'lv', englishName: 'Latvian', nativeName: 'Latviešu' },
  { code: 'lt', englishName: 'Lithuanian', nativeName: 'Lietuvių' },
  { code: 'mk', englishName: 'Macedonian', nativeName: 'Македонски' },
  { code: 'ms', englishName: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'ml', englishName: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'mt', englishName: 'Maltese', nativeName: 'Malti' },
  { code: 'mr', englishName: 'Marathi', nativeName: 'मराठी' },
  { code: 'mn', englishName: 'Mongolian', nativeName: 'Монгол' },
  { code: 'ne', englishName: 'Nepali', nativeName: 'नेपाली' },
  { code: 'no', englishName: 'Norwegian', nativeName: 'Norsk' },
  { code: 'nb', englishName: 'Norwegian Bokmål', nativeName: 'Norsk bokmål' },
  { code: 'nn', englishName: 'Norwegian Nynorsk', nativeName: 'Norsk nynorsk' },
  { code: 'oc', englishName: 'Occitan', nativeName: 'Occitan' },
  { code: 'fa', englishName: 'Persian', nativeName: 'فارسی' },
  { code: 'pl', englishName: 'Polish', nativeName: 'Polski' },
  { code: 'pt', englishName: 'Portuguese', nativeName: 'Português' },
  { code: 'pa', englishName: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'ro', englishName: 'Romanian', nativeName: 'Română' },
  { code: 'ru', englishName: 'Russian', nativeName: 'Русский' },
  { code: 'gd', englishName: 'Scottish Gaelic', nativeName: 'Gàidhlig' },
  { code: 'sr', englishName: 'Serbian', nativeName: 'Српски' },
  { code: 'si', englishName: 'Sinhala', nativeName: 'සිංහල' },
  { code: 'sk', englishName: 'Slovak', nativeName: 'Slovenčina' },
  { code: 'sl', englishName: 'Slovenian', nativeName: 'Slovenščina' },
  { code: 'so', englishName: 'Somali', nativeName: 'Soomaali' },
  { code: 'es', englishName: 'Spanish', nativeName: 'Español' },
  { code: 'sw', englishName: 'Swahili', nativeName: 'Kiswahili' },
  { code: 'sv', englishName: 'Swedish', nativeName: 'Svenska' },
  { code: 'tl', englishName: 'Tagalog', nativeName: 'Tagalog' },
  { code: 'ta', englishName: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'te', englishName: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'th', englishName: 'Thai', nativeName: 'ไทย' },
  { code: 'tr', englishName: 'Turkish', nativeName: 'Türkçe' },
  { code: 'uk', englishName: 'Ukrainian', nativeName: 'Українська' },
  { code: 'ur', englishName: 'Urdu', nativeName: 'اردو' },
  { code: 'uz', englishName: 'Uzbek', nativeName: 'Oʻzbek' },
  { code: 'vi', englishName: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'cy', englishName: 'Welsh', nativeName: 'Cymraeg' },
  { code: 'xh', englishName: 'Xhosa', nativeName: 'isiXhosa' },
  { code: 'yi', englishName: 'Yiddish', nativeName: 'ייִדיש' },
  { code: 'yo', englishName: 'Yoruba', nativeName: 'Yorùbá' },
  { code: 'zu', englishName: 'Zulu', nativeName: 'isiZulu' },
];

const CATALOG_BY_CODE = new Map<string, LanguageCatalogEntry>(
  ISO_639_1_LANGUAGES.map((entry) => [entry.code, entry]),
);

/**
 * Normalizes a language tag (e.g. `EN`, `en-US`, `fr_FR`) to its lowercase ISO 639-1 primary code.
 */
export function normalizeLanguageCode(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  const primary = trimmed.split(/[-_]/)[0] ?? '';
  return primary;
}

export function isKnownLanguageCode(code: string | null | undefined): boolean {
  const normalized = normalizeLanguageCode(code);
  return normalized.length > 0 && CATALOG_BY_CODE.has(normalized);
}

function createDisplayNames(locale: string): Intl.DisplayNames | null {
  try {
    if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') {
      return null;
    }
    return new Intl.DisplayNames([locale], { type: 'language' });
  } catch {
    return null;
  }
}

/**
 * Returns a human-readable display name for an ISO 639-1 language code.
 * Uses `Intl.DisplayNames` when available and safely falls back to the curated catalog.
 */
export function getLanguageDisplayName(code: string | null | undefined, locale = 'en'): string {
  const normalized = normalizeLanguageCode(code);
  if (!normalized) return '';

  const entry = CATALOG_BY_CODE.get(normalized);
  const displayNames = createDisplayNames(locale);
  if (displayNames) {
    try {
      const formatted = displayNames.of(normalized);
      if (formatted && formatted.toLowerCase() !== normalized) {
        return formatted;
      }
    } catch {
      // Fall back to curated catalog below
    }
  }

  return entry?.englishName ?? normalized.toUpperCase();
}

export function formatLanguageOptionLabel(name: string, nativeName: string): string {
  if (!nativeName || nativeName.toLowerCase() === name.toLowerCase()) {
    return name;
  }
  return `${name} — ${nativeName}`;
}

export function getLanguageOption(code: string | null | undefined, locale = 'en'): LanguageOption | null {
  const normalized = normalizeLanguageCode(code);
  if (!normalized) return null;

  const entry = CATALOG_BY_CODE.get(normalized);
  const name = getLanguageDisplayName(normalized, locale);
  const nativeName = entry?.nativeName ?? name;
  return {
    code: normalized,
    name,
    nativeName,
    label: formatLanguageOptionLabel(name, nativeName),
  };
}

export function getAllLanguageOptions(locale = 'en'): LanguageOption[] {
  const displayNames = createDisplayNames(locale);

  return ISO_639_1_LANGUAGES.map((entry) => {
    let name = entry.englishName;
    if (displayNames) {
      try {
        const formatted = displayNames.of(entry.code);
        if (formatted && formatted.toLowerCase() !== entry.code) {
          name = formatted;
        }
      } catch {
        name = entry.englishName;
      }
    }
    return {
      code: entry.code,
      name,
      nativeName: entry.nativeName,
      label: formatLanguageOptionLabel(name, entry.nativeName),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function foldForSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Filters language options by ISO code, English/display name, or native name (diacritic-insensitive).
 * Ranks exact ISO code matches and prefix matches ahead of substring matches.
 */
export function filterLanguageOptions(
  options: readonly LanguageOption[],
  rawQuery: string,
): LanguageOption[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [...options];

  const foldedQuery = foldForSearch(trimmed);

  const scored: Array<{ option: LanguageOption; rank: number }> = [];
  for (const option of options) {
    const code = option.code.toLowerCase();
    const name = foldForSearch(option.name);
    const native = foldForSearch(option.nativeName);

    let rank = -1;
    if (code === foldedQuery) {
      rank = 0;
    } else if (name.startsWith(foldedQuery) || native.startsWith(foldedQuery)) {
      rank = 1;
    } else if (code.startsWith(foldedQuery)) {
      rank = 2;
    } else if (name.includes(foldedQuery) || native.includes(foldedQuery)) {
      rank = 3;
    }

    if (rank >= 0) {
      scored.push({ option, rank });
    }
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.option.name.localeCompare(b.option.name);
  });

  return scored.map((item) => item.option);
}

export function loadRecentLanguages(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_LANGUAGES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const code = normalizeLanguageCode(item);
      if (!code || !CATALOG_BY_CODE.has(code) || seen.has(code)) continue;
      seen.add(code);
      result.push(code);
      if (result.length >= MAX_RECENT_LANGUAGES) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function saveRecentLanguage(rawCode: string): string[] {
  const code = normalizeLanguageCode(rawCode);
  if (!code || !CATALOG_BY_CODE.has(code)) {
    return loadRecentLanguages();
  }
  const existing = loadRecentLanguages();
  const next = [code, ...existing.filter((item) => item !== code)].slice(0, MAX_RECENT_LANGUAGES);
  try {
    localStorage.setItem(RECENT_LANGUAGES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or security errors
  }
  return next;
}
