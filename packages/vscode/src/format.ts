import { harnessDisplayName } from './brands.ts';
import type { LineBlame } from './types.ts';

export function isAiAttributed(line: LineBlame): boolean {
  return Boolean(line.harness && line.evidence !== 'unattributed');
}

export function formatEvidenceLabel(evidence: string): string {
  switch (evidence) {
    case 'verified':
      return 'Verified (line-level log evidence)';
    case 'manual':
      return 'Manual';
    case 'declared':
      return 'Declared (commit stamp / trailer)';
    case 'inferred':
      return 'Inferred';
    case 'unattributed':
      return 'Unattributed';
    default:
      return evidence;
  }
}

export function formatSessionTimestamp(sessionTime: number | null, tzOffsetSeconds = 0): string | null {
  if (sessionTime === null || !Number.isFinite(sessionTime) || sessionTime <= 0) {
    return null;
  }
  const shifted = new Date((sessionTime + tzOffsetSeconds) * 1000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

export function formatInlineLabel(line: LineBlame, showUnattributed: boolean): string | null {
  if (line.harness && line.evidence !== 'unattributed') {
    const parts = [harnessDisplayName(line.harness)];
    if (line.model) parts.push(line.model);
    if (line.evidence) parts.push(line.evidence);
    if (line.commit) parts.push(line.commit);
    return `  ✦ ${parts.join(' · ')}`;
  }
  if (line.name && line.evidence !== 'unattributed') {
    const parts = [line.name];
    if (line.commit) parts.push(line.commit);
    return `  ${parts.join(' · ')}`;
  }
  if (showUnattributed) {
    return line.commit ? `  Unattributed · ${line.commit}` : '  Unattributed';
  }
  return null;
}

export function formatUnsavedInlineLabel(): string {
  return '  ✦ Unsaved changes';
}

export function formatUnsavedHoverMarkdown(): string {
  return '**Creditia AI Blame**\n\nUnsaved edits on this line. Save and commit to update git blame attribution.';
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}[\]()#+\-.!|]/g, '\\$&');
}

export function formatHoverMarkdown(line: LineBlame, tzOffsetSeconds = 0): string {
  const rows: string[] = [];

  if (line.harness) {
    const label = harnessDisplayName(line.harness);
    const title = label !== line.harness ? `${label} (\`${line.harness}\`)` : label;
    rows.push(`**Creditia AI Blame** — ${title}`);
  } else if (line.name) {
    rows.push(`**Creditia AI Blame** — ${escapeMarkdown(line.name)}`);
  } else {
    rows.push('**Creditia AI Blame** — Unattributed');
  }

  const fields: Array<[string, string]> = [];

  if (line.harness) {
    fields.push(['Harness', `\`${line.harness}\``]);
  }
  if (line.model) {
    fields.push(['Model', `\`${line.model}\``]);
  }
  if (line.evidence) {
    fields.push(['Evidence', formatEvidenceLabel(line.evidence)]);
  }
  if (line.commit) {
    const commitMeta = line.date ? `\`${line.commit}\` (${line.date})` : `\`${line.commit}\``;
    fields.push(['Commit', commitMeta]);
  } else if (line.date) {
    fields.push(['Date', line.date]);
  }
  // Respect cfg.privacy.hide_titles: omit empty or hidden commit subjects
  if (line.subject && line.subject.trim().length > 0) {
    fields.push(['Subject', escapeMarkdown(line.subject.trim())]);
  }
  if (line.unit) {
    // Respect cfg.privacy.hide_titles: omit empty or hidden unit titles
    const hasTitle = Boolean(line.unitTitle && line.unitTitle.trim().length > 0);
    const unitText = hasTitle
      ? `\`${line.unit}\` — ${escapeMarkdown(line.unitTitle!.trim())}`
      : `\`${line.unit}\``;
    fields.push(['Unit', unitText]);
  }
  if (line.session) {
    const sessionTs = formatSessionTimestamp(line.sessionTime, tzOffsetSeconds);
    const sessionText = sessionTs ? `\`${line.session}\` (${sessionTs})` : `\`${line.session}\``;
    fields.push(['Session', sessionText]);
  }

  if (fields.length > 0) {
    rows.push('');
    for (const [k, v] of fields) {
      rows.push(`- **${k}:** ${v}`);
    }
  }

  return rows.join('\n');
}

export function createGutterSvgDataUri(hexColor: string): string {
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(hexColor) ? hexColor : '#3B82F6';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="6" height="16" viewBox="0 0 6 16"><rect x="2" y="1" width="3" height="14" rx="1.5" fill="${safeColor}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}
