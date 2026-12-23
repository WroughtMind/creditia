export type EvidenceLevel = 'verified' | 'manual' | 'declared' | 'inferred' | 'unattributed';

export interface LineBlame {
  line: number;
  contributor: string;
  harness: string | null;
  model: string | null;
  name: string | null;
  evidence: EvidenceLevel | string;
  commit: string;
  date: string | null;
  subject: string | null;
  unit: string | null;
  unitTitle: string | null;
  session: string | null;
  sessionTime: number | null;
}

export interface FileBlameResult {
  file: string;
  head: string;
  tzOffset: number;
  lines: LineBlame[];
  summary?: string;
}

export interface ExtensionConfig {
  enabled: boolean;
  binaryPath: string;
  showGutterMarkers: boolean;
  showInlineAnnotation: boolean;
  showUnattributed: boolean;
  timeoutMs: number;
  harnessColors: Record<string, string>;
}

export type BlameErrorKind =
  | 'not_installed'
  | 'not_git_repo'
  | 'not_tracked'
  | 'cancelled'
  | 'timeout'
  | 'error';

export type BlameRunResult =
  | { ok: true; data: FileBlameResult; repoRoot: string }
  | { ok: false; kind: BlameErrorKind; message: string };

export interface StatusState {
  kind: 'active' | 'disabled' | 'loading' | 'not_installed' | 'not_git_repo' | 'untracked' | 'error';
  detail?: string;
}
