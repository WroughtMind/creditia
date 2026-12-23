/**
 * Resolve CLI language in priority order:
 * `--lang` -> `CREDITIA_LANG` -> `LC_ALL` -> `LC_MESSAGES` -> `LANG` -> `'en'`.
 * Empty or whitespace-only values are treated as unset.
 */
export function resolveLang(flagLang: string | undefined, env: NodeJS.ProcessEnv = process.env): 'zh' | 'en' {
  for (const raw of [flagLang, env.CREDITIA_LANG, env.LC_ALL, env.LC_MESSAGES, env.LANG]) {
    const value = raw?.trim().toLowerCase();
    if (!value) continue;
    return value.startsWith('zh') || value === 'cn' || value === 'chinese' ? 'zh' : 'en';
  }
  return 'en';
}
