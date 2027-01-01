/** 运行时平台能力：浏览器构建里把仅限桌面端的能力关掉，本地开发服务器可按需开启模拟桌面能力做 UI 测试 */
export interface Capabilities {
  /** 程序坞 / 应用图标切换 */
  appIcon: boolean;
  /** 后台监听 Git 新提交并自动增量分析 */
  gitWatch: boolean;
  /** 本地 AI 工具日志备份与数据源检查（「数据」设置页） */
  localData: boolean;
  /** 通过系统目录选择器添加本地仓库（「添加文件夹…」、Cmd/Ctrl+O） */
  addFolder: boolean;
  /** 重新分析本地 Git 仓库（「重新分析」、Cmd/Ctrl+R） */
  reanalyze: boolean;
  /** 在访达 / 资源管理器中打开项目目录 */
  revealFolder: boolean;
  /** 写入本地 Git 钩子与 GitHub 发版工作流 */
  integrations: boolean;
  /** 关联或取消关联额外本地目录（worktree、旧路径等） */
  linkFolder: boolean;
  /** 扫描本机包含 AI 工具日志的 Git 仓库 */
  discoverProjects: boolean;
}

export const WEB_CAPABILITIES: Readonly<Capabilities> = Object.freeze({
  appIcon: false,
  gitWatch: false,
  localData: false,
  addFolder: false,
  reanalyze: false,
  revealFolder: false,
  integrations: false,
  linkFolder: false,
  discoverProjects: false,
});

export const DESKTOP_SIM_CAPABILITIES: Readonly<Capabilities> = Object.freeze({
  appIcon: true,
  gitWatch: true,
  localData: true,
  addFolder: true,
  reanalyze: true,
  revealFolder: false,
  integrations: true,
  linkFolder: true,
  discoverProjects: true,
});

export function resolveCapabilities(options: {
  demo?: boolean;
  dev?: boolean;
  search?: string;
  simulateDesktop?: boolean;
}): Capabilities {
  if (options.demo) return { ...WEB_CAPABILITIES };
  const params = new URLSearchParams(options.search ?? '');
  const desktop =
    Boolean(options.dev) && (Boolean(options.simulateDesktop) || params.has('desktop') || params.has('fresh'));
  return desktop ? { ...DESKTOP_SIM_CAPABILITIES } : { ...WEB_CAPABILITIES };
}
