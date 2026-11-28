import './tokens.css';

/** 三端共用的常量与工具；具体组件后续按需补充 */
export const UI_VERSION = '0.1.0';

/** 行程状态对应的展示色，移动端与后台共用一套口径 */
export const tripStatusText: Record<string, string> = {
  draft: '草稿',
  confirmed: '已确认',
  archived: '已归档',
  deleted: '已删除',
};

export const tripStatusColor: Record<string, string> = {
  draft: 'var(--zl-text-3)',
  confirmed: 'var(--zl-color-primary)',
  archived: 'var(--zl-color-warning)',
  deleted: 'var(--zl-text-3)',
};
