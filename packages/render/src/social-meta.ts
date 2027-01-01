// Shared Open Graph & Twitter Card metadata builder for hosted pages and offline HTML exports.
// Intentionally zero-dependency so browser bundles (e.g. vibe replay) stay small.

export const SITE_ORIGIN = 'https://wroughtmind.github.io/creditia/';

export interface SocialMetaOptions {
  title: string;
  description: string;
  image?: string;
  url?: string;
  baseUrl?: string;
  twitterCard?: 'summary_large_image' | 'summary';
}

export const escAttr = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]!);

export function resolveMetaUrl(value: string | undefined, baseUrl?: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (/^(?:https?:|data:)/i.test(trimmed)) return trimmed;
  if (!baseUrl) return trimmed;
  try {
    return new URL(trimmed, baseUrl).href;
  } catch {
    return trimmed;
  }
}

export function defaultOgImage(lang?: string, baseUrl = SITE_ORIGIN): string {
  const file = lang === 'en' ? 'assets/og-en.png' : 'assets/og-zh.png';
  return resolveMetaUrl(file, baseUrl) ?? `${SITE_ORIGIN}${file}`;
}

export function socialMeta(options: SocialMetaOptions): string {
  const title = options.title.trim() || 'creditia';
  const description = options.description.trim() || title;
  const image = resolveMetaUrl(options.image, options.baseUrl) ?? defaultOgImage(undefined, options.baseUrl);
  const url = resolveMetaUrl(options.url, options.baseUrl);
  const card = options.twitterCard ?? 'summary_large_image';

  const lines = [
    `<meta property="og:title" content="${escAttr(title)}">`,
    `<meta property="og:description" content="${escAttr(description)}">`,
    `<meta property="og:image" content="${escAttr(image)}">`,
  ];
  if (url) lines.push(`<meta property="og:url" content="${escAttr(url)}">`);
  lines.push(`<meta name="twitter:card" content="${escAttr(card)}">`);
  return lines.join('\n');
}

const EXISTING_SOCIAL_META = /\n?<meta\s+(?:property="og:(?:title|description|image|url)"|name="twitter:card")\s+content="[^"]*"\s*\/?>/gi;

export function injectSocialMeta(html: string, options: SocialMetaOptions): string {
  const tags = socialMeta(options);
  const cleaned = html.replace(EXISTING_SOCIAL_META, '');
  if (cleaned.includes('<!--__SOCIAL_META__-->')) {
    return cleaned.replace('<!--__SOCIAL_META__-->', () => tags);
  }
  if (/<\/title>/i.test(cleaned)) {
    return cleaned.replace(/<\/title>/i, (match) => `${match}\n${tags}`);
  }
  if (/<\/head>/i.test(cleaned)) {
    return cleaned.replace(/<\/head>/i, (match) => `${tags}\n${match}`);
  }
  return cleaned;
}
