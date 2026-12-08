/**
 * 业务错误码。区间划分见 docs/design/04.API接口设计.md §1.3，
 * 新增错误码必须落在对应区间内，避免与其它域冲突。
 */

export const ErrorCode = {
  // 通用 10000-10999
  Ok: 0,
  ValidationFailed: 10001,
  Unauthorized: 10002,
  Forbidden: 10003,
  NotFound: 10004,
  Conflict: 10005,
  RateLimited: 10006,
  InternalError: 10007,

  // 账号与身份 11000-11999
  InvalidCode: 11001,
  AccountDisabled: 11002,
  AccountDeactivating: 11003,
  AgreementNotAccepted: 11004,

  // 规划与行程 12000-12999
  InvalidCondition: 12001,
  TripNotEditable: 12002,
  OverBudget: 12003,
  TimeConflict: 12004,
  MemberCannotEditBudget: 12005,
  ProposalInvalid: 12006,
  InvitationInvalid: 12007,
  GuideParseFailed: 12008,
  /** 链接导入：输入合法但该笔记内容不可用（已删除 / token 失效 / 无正文 / 抓取失败） */
  GuideLinkUnavailable: 12009,

  // 旅行服务 13000-13999
  FavoriteTargetMissing: 13001,
  ExportFailed: 13002,

  // 内容供给 14000-14999
  ContentOffline: 14001,
  FieldNotCalibratable: 14002,
  /** 介绍审核：草稿状态已变化（他人已审 / 已重生成） */
  IntroReviewConflict: 14003,

  // 运营治理 15000-15999
  AdminForbidden: 15001,
  AccountRestricted: 15002,
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** 默认文案；具体接口可覆盖，但不得暴露内部细节 */
export const ErrorMessage: Record<number, string> = {
  [ErrorCode.ValidationFailed]: '参数校验失败',
  [ErrorCode.Unauthorized]: '登录已失效，请重新登录',
  [ErrorCode.Forbidden]: '没有权限执行该操作',
  [ErrorCode.NotFound]: '资源不存在',
  [ErrorCode.Conflict]: '数据状态已变化，请刷新后重试',
  [ErrorCode.RateLimited]: '操作过于频繁，请稍后再试',
  [ErrorCode.InternalError]: '服务异常，请稍后再试',
  [ErrorCode.InvalidCode]: '验证码错误或已过期',
  [ErrorCode.AccountDisabled]: '账号已停用',
  [ErrorCode.AccountDeactivating]: '账号注销中，可撤销',
  [ErrorCode.AgreementNotAccepted]: '请先同意服务协议',
  [ErrorCode.InvalidCondition]: '出行条件不完整或不合法',
  [ErrorCode.TripNotEditable]: '当前行程不可编辑',
  [ErrorCode.OverBudget]: '超出预算且未确认让步',
  [ErrorCode.TimeConflict]: '时间安排存在冲突',
  [ErrorCode.MemberCannotEditBudget]: '仅创建者可修改预算与出行条件',
  [ErrorCode.ProposalInvalid]: '提案不存在或已失效',
  [ErrorCode.InvitationInvalid]: '邀请码无效、已过期或人数已满',
  [ErrorCode.GuideParseFailed]: '解析服务暂不可用，请稍后重试',
  [ErrorCode.GuideLinkUnavailable]: '链接内容暂时无法读取，请改用粘贴正文导入',
  [ErrorCode.FavoriteTargetMissing]: '收藏对象不存在',
  [ErrorCode.ExportFailed]: '导出失败，请重试',
  [ErrorCode.ContentOffline]: '内容已下架',
  [ErrorCode.FieldNotCalibratable]: '该字段不支持人工校准',
  [ErrorCode.IntroReviewConflict]: '介绍状态已变化，请刷新后重试',
  [ErrorCode.AdminForbidden]: '后台权限不足',
  [ErrorCode.AccountRestricted]: '该账号操作受限',
};
