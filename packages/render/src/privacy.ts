// 公开与分享前的隐私检查及脱敏：credits.json 里会公开哪些字段（列出几个样例），以及看起来不该公开的东西（密钥、邮箱、本机路径、内网地址）。
// 只看档案里本来就有的文字，不读代码；按类别隐藏只改克隆出的副本，不动本机档案。

export type Cat = 'project' | 'titles' | 'paths' | 'people' | 'hours' | 'repos';
export const CATS: Cat[] = ['project', 'titles', 'paths', 'people', 'hours', 'repos'];

export const DEFAULT_PROJECT_NAME: Record<'zh' | 'en', string> = {
  zh: '未命名项目',
  en: 'Untitled project',
};

export interface Risk { cat: Cat; kind: string; text: string }
export interface Report {
  project: string;
  /** 每类有几条、前几条样例 */
  cats: Record<Cat, { n: number; samples: string[] }>;
  risks: Risk[];
}

export interface RedactOptions {
  /** 可选的项目显示别名；提供时替换 out.project.name */
  projectName?: string;
  /** 本地化占位符语言（未提供别名且隐藏 project 时使用） */
  lang?: 'zh' | 'en';
}

const SCHEME_CREDENTIAL_RE = /([a-z][a-z0-9+.-]*:\/\/)[^\s/]+@/i;
const REPO_SCHEMELESS_CREDENTIAL_RE = /^(?:[^\s/@]+\/[^\s/]+|[^\s/]+)@(?=[^\s/@]+[/:])/;

export function stripRepoCredentials(raw: string): string {
  const s = String(raw);
  const scheme = /^([a-z][a-z0-9+.-]*:\/\/)(.*)$/i.exec(s);
  if (scheme) {
    const [, prefix, rest] = scheme;
    const slash = rest.search(/[/?#]/);
    const authority = slash === -1 ? rest : rest.slice(0, slash);
    const tail = slash === -1 ? '' : rest.slice(slash);
    const at = authority.lastIndexOf('@');
    return at === -1 ? s : `${prefix}${authority.slice(at + 1)}${tail}`;
  }
  const m = REPO_SCHEMELESS_CREDENTIAL_RE.exec(s);
  return m ? s.slice(m[0].length) : s;
}

export function maskRepoCredentials(raw: string): string {
  const s = String(raw);
  if (SCHEME_CREDENTIAL_RE.test(s)) {
    return s.replace(new RegExp(SCHEME_CREDENTIAL_RE.source, 'gi'), '$1***@');
  }
  if (REPO_SCHEMELESS_CREDENTIAL_RE.test(s)) {
    return s.replace(REPO_SCHEMELESS_CREDENTIAL_RE, '***@');
  }
  return s;
}

const PATTERNS: [string, RegExp][] = [
  ['key', /\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|glpat-[A-Za-z0-9_-]{16,})/],
  ['key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['credential', SCHEME_CREDENTIAL_RE],
  ['email', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
  ['local-path', /(?:^|[\s"'(])(?:\/Users\/|\/home\/|\/root\/|[A-Za-z]:\\Users\\)[^\s"')]+/],
  ['internal-host', /\b(?:localhost|[a-z0-9-]+\.(?:local|internal|corp|lan|intranet))\b|\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/i],
];

/** 隐藏标题时的写法：和核心 hide_titles 一致 */
const isPlaceholder = (u: any) => /^PR #\d+$/.test(u.title ?? '') || /^[0-9a-f]{7}$/.test(u.title ?? '');
const isProjectPlaceholder = (name: string) => name === DEFAULT_PROJECT_NAME.zh || name === DEFAULT_PROJECT_NAME.en;

export function check(raw: any): Report {
  const rawProjectName = String(raw?.project?.name ?? '').trim();
  const project = rawProjectName && !isProjectPlaceholder(rawProjectName) ? [rawProjectName] : [];
  const titles = (raw?.units ?? []).filter((u: any) => u.title && !isPlaceholder(u)).map((u: any) => String(u.title));
  const paths = (raw?.files ?? []).filter((f: any) => f.path).map((f: any) => String(f.path));
  const projectAuthor = typeof raw?.project?.author === 'string'
    ? raw.project.author
    : typeof raw?.project?.author?.name === 'string'
      ? raw.project.author.name
      : '';
  const people = [...new Set([
    ...(raw?.contributors ?? []).filter((c: any) => c.kind === 'human'),
    ...(raw?.authors ?? []),
    ...(raw?.directors ?? []),
  ].filter((c: any) => c.name).map((c: any) => String(c.name)).concat(projectAuthor ? [projectAuthor] : []))] as string[];
  const hours = (raw?.sessions ?? []).length + ((raw?.clock ?? []).flat().some((x: number) => x > 0) ? 1 : 0);
  const repos = (raw?.project?.repos ?? []).map(String);
  const cats: Report['cats'] = {
    project: { n: project.length, samples: project.slice(0, 1) },
    titles: { n: titles.length, samples: titles.slice(0, 3) },
    paths: { n: paths.length, samples: paths.slice(0, 3) },
    people: { n: people.length, samples: people.slice(0, 5) },
    hours: { n: hours, samples: [] },
    repos: { n: repos.length, samples: repos.slice(0, 3).map(maskRepoCredentials) },
  };
  const risks: Risk[] = [];
  const scan = (cat: Cat, list: string[]) => {
    const patterns: [string, RegExp][] = cat === 'repos'
      ? [...PATTERNS.slice(0, 3), ['credential', REPO_SCHEMELESS_CREDENTIAL_RE], ...PATTERNS.slice(3)]
      : PATTERNS;
    for (const text of list) for (const [kind, re] of patterns) if (re.test(text)) {
      // 密钥、密码不原样印出来
      const shown = kind === 'credential'
        ? maskRepoCredentials(text)
        : kind === 'key'
          ? text.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), (x) => x.slice(0, 6) + '…')
          : text;
      risks.push({ cat, kind, text: shown.length > 120 ? shown.slice(0, 117) + '…' : shown });
      break;
    }
  };
  scan('project', project);
  scan('titles', titles);
  scan('paths', paths);
  scan('people', people);
  scan('repos', repos);
  return { project: String(raw?.project?.name ?? ''), cats, risks };
}

/** 生成脱敏副本：按类别隐藏，绝不修改输入。仓库地址里的账号密码总是去掉 */
export function redact(raw: any, hide: Set<Cat>, opts: RedactOptions = {}): any {
  const out = structuredClone(raw);
  const alias = opts.projectName?.trim() || '';
  const placeholder = opts.lang === 'zh' ? DEFAULT_PROJECT_NAME.zh : DEFAULT_PROJECT_NAME.en;
  if (hide.has('project') || alias) {
    if (!out.project || typeof out.project !== 'object') out.project = {};
    out.project.name = alias || placeholder;
  }
  if (hide.has('titles')) {
    for (const u of out.units ?? []) {
      u.title = String(u.id ?? '').startsWith('pr:') ? `PR #${String(u.id).slice(3)}` : String(u.commits?.[0] ?? '').slice(0, 7);
    }
  }
  if (hide.has('paths')) {
    for (const f of out.files ?? []) delete f.path;
  }
  if (hide.has('people')) {
    for (const c of out.contributors ?? []) if (c.kind === 'human') delete c.name;
    for (const a of [...(out.authors ?? []), ...(out.directors ?? [])]) delete a.name;
    if (out.project && 'author' in out.project) delete out.project.author;
  }
  if (hide.has('hours')) {
    delete out.sessions;
    delete out.clock;
  }
  if (out.project) {
    if (hide.has('repos')) delete out.project.repos;
    else if (Array.isArray(out.project.repos)) out.project.repos = out.project.repos.map(stripRepoCredentials);
  }
  return out;
}

/** 文字：中英文 */
export const CAT_NAMES: Record<Cat, [string, string]> = {
  project: ['项目名', 'project name'],
  titles: ['PR / 提交标题', 'PR / commit titles'],
  paths: ['文件路径', 'file paths'],
  people: ['人名', "people's names"],
  hours: ['工作时间（会话起止、作息图）', 'working hours (session times, punch card)'],
  repos: ['仓库地址', 'repository URLs'],
};
export const RISK_NAMES: Record<string, [string, string]> = {
  key: ['像是密钥', 'looks like a secret key'],
  credential: ['地址里带账号密码', 'URL with credentials'],
  email: ['邮箱', 'email address'],
  'local-path': ['本机路径', 'local path'],
  'internal-host': ['内网地址', 'internal host'],
};
