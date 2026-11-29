import { z } from 'zod';

// ==================== 基础共享类型 ====================

export const LocaleSchema = z.enum(['en', 'zh']);
export type Locale = z.infer<typeof LocaleSchema>;

export const SafetyLevelSchema = z.enum(['green', 'yellow', 'gray', 'red']);
export type SafetyLevel = z.infer<typeof SafetyLevelSchema>;

export const BoardTypeSchema = z.enum(['all_time', 'new', 'trending', 'trending_simple']);
export type BoardType = z.infer<typeof BoardTypeSchema>;

export const PublicApiErrorCodeSchema = z.enum([
  'invalid_request',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'not_appealable',
  'invalid_rule',
  'manual_verification_required',
  'rate_limited',
  'snapshot_unavailable',
  'service_unavailable',
  'internal_error',
]);

export interface PublicApiErrorResponse {
  error: {
    code: z.infer<typeof PublicApiErrorCodeSchema>;
    message: string;
    details?: { cooldownUntil?: string; appealId?: string };
  };
}

export const RuleHitSchema = z.object({
  ruleId: z.string(), // e.g. "R-01", "Y-02", "G-01"
  evidenceEn: z.string(),
  evidenceZh: z.string().nullable(),
});
export type RuleHit = z.infer<typeof RuleHitSchema>;

const BooleanQuerySchema = z.preprocess((value) => {
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return value;
}, z.boolean().optional());

// ==================== 1. 榜单查询 GET /api/v1/leaderboard ====================

export const LeaderboardQuerySchema = z.object({
  board: BoardTypeSchema.default('all_time'),
  locale: LocaleSchema.default('en'),
  connectors: z.array(z.string()).max(20).optional(), // 多选 AND 筛选
  onlyLowRisk: BooleanQuerySchema,
  hideInsufficient: BooleanQuerySchema,
  safetyLevel: SafetyLevelSchema.optional(), // T-13 审计结果透镜；设置时优先于 onlyLowRisk/hideInsufficient
  hasRoutine: BooleanQuerySchema,
  category: z.string().max(64).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  redPage: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;

export interface LeaderboardItemDTO {
  botId: string;
  slug: string;
  name: string;
  officialUrl: string;
  summary: string;
  isSummaryMachineTranslated: boolean;
  rank: number | null; // 🔴 为 null
  rankDelta7d: number | null;
  isNew: boolean;
  displayScore: number;
  safetyLevel: SafetyLevel;
  authorHandle: string | null; // T-13：行内作者展示
  category: { key: string; name: string } | null; // T-13：行内分类展示（按 locale 取名）
  subTags: string[];
  connectors: { key: string; name: string; icon: string }[];
  githubCitations: number;
  xCitations: number;
  newCitations7d?: number;
  weeklyGrowthRate?: number | null; // 仅正式 trending 有值
  rawUpvotes: number;
  userUpvoted: boolean;
  userBookmarked: boolean;
  userInstalled: boolean;
}

export interface SafetyLevelTotals {
  green: number;
  yellow: number;
  gray: number;
  red: number;
}

export interface LeaderboardResponseDTO {
  snapshotDate: string; // YYYY-MM-DD
  revision: number;
  updatedAtUtc: string; // ISO string
  boardType: BoardType;
  trendingMode: 'closed' | 'simple' | 'formal';
  xDataCutoffDate: string | null;
  levelTotals: SafetyLevelTotals; // T-13：应用除风险档位筛选外的全部筛选后的各档总数（含不计名次的 🔴）
  items: LeaderboardItemDTO[];
  collapsedRedItems: LeaderboardItemDTO[]; // 统一折叠在底部，仅 onlyLowRisk=false 时返回
  total: number;
  hasMore: boolean;
  collapsedRedTotal: number;
  collapsedRedHasMore: boolean;
  collapsedRedPage: number;
}

// ==================== 1.1 公开筛选项 GET /api/v1/filters ====================

export const PublicFiltersQuerySchema = z.object({
  locale: LocaleSchema.default('en'),
});

export interface PublicFiltersDTO {
  connectors: { key: string; name: string; icon: string; count: number }[]; // T-13：count = 收录且 active 的 Bot 数（含高风险）
  categories: { key: string; name: string; count: number }[]; // T-13：同上
}

// ==================== 2. 详情页 GET /api/v1/bots/[slug] ====================
// 严禁包含 rawStorageKey 或任何配置原文

export interface BotDetailDTO {
  id: string;
  slug: string;
  name: string;
  officialUrl: string; // status=archived 时前端隐藏按钮，后端保留记录
  status: 'active' | 'archived';
  archivedAt: string | null;
  authorHandle: string | null;
  categories: { key: string; name: string }[];
  rankings: { allTime: number | null; new: number | null; trending: number | null; bestHistoricalRank: number | null };
  summary: string;
  isSummaryMachineTranslated: boolean;
  rawUpvotes: number;
  userUpvoted: boolean;
  userBookmarked: boolean;
  userInstalled: boolean;
  safetyCard: {
    safetyLevel: SafetyLevel;
    subTags: string[];
    auditMode: 'manual' | 'auto';
    scannedAt: string;
    zhProofread: boolean;
    fallbackToEnglish: boolean; // locale==='zh' && !zhProofread
    ruleHits: { ruleId: string; evidence: string }[];
    permissions: { connectorKey: string; name: string; scope: 'read' | 'write' | 'send' }[];
  };
  citations: {
    githubCount: number;
    xCount: number;
    xDataCutoffDate: string | null;
    items: {
      sourceType: 'github' | 'x';
      sourceUrl: string;
      citerHandle: string;
      citedAt: string;
      isManual: boolean;
    }[];
  };
  appeals: {
    authorVerification: 'verified' | 'manual_required' | 'unauthenticated' | 'not_author';
    canAppeal: boolean;
    cooldownUntil: string | null;
    activeAppeal: { id: string; openedAt: string; dueAt: string } | null;
    publicHistory: {
      id: string;
      status: 'upheld' | 'revised';
      resolution: string;
      resolvedAt: string;
    }[];
  };
}

export interface VoteRequestDTO {
  active: boolean;
  navSource?: 'board' | 'search' | 'filter' | 'detail' | 'external';
}

export const VoteRequestSchema = z.object({
  active: z.boolean(),
  navSource: z.enum(['board', 'search', 'filter', 'detail', 'external']).optional(),
});

export interface VoteResponseDTO {
  botId: string;
  active: boolean;
  rawUpvotes: number;
}

export const BookmarkRequestSchema = z.object({ active: z.boolean() });

export interface BookmarkResponseDTO {
  botId: string;
  active: boolean;
}

export const BookmarkListQuerySchema = z.object({
  locale: LocaleSchema.default('en'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export interface BookmarkItemDTO {
  botId: string;
  slug: string;
  name: string;
  officialUrl: string;
  summary: string;
  isSummaryMachineTranslated: boolean;
  safetyLevel: SafetyLevel;
  rank: number | null;
  bookmarkedAt: string;
}

export interface BookmarkListResponseDTO {
  items: BookmarkItemDTO[];
  total: number;
  hasMore: boolean;
}

// ==================== 2.1 MyBots 个人化 GET /api/v1/my-bots ====================

export const MyBotsViewSchema = z.enum(['created', 'installed', 'bookmarked', 'developers']);
export type MyBotsView = z.infer<typeof MyBotsViewSchema>;

export const MyBotsQuerySchema = z.object({
  view: MyBotsViewSchema.default('installed'),
  locale: LocaleSchema.default('en'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export const InstallationRequestSchema = z.object({ active: z.boolean() });

export interface InstallationResponseDTO {
  botId: string;
  active: boolean;
}

export const DeveloperFollowRequestSchema = z.object({
  provider: z.enum(['x', 'github']),
  handle: z.string().trim().min(1).max(64),
  active: z.boolean(),
});

export interface DeveloperFollowResponseDTO {
  provider: 'x' | 'github';
  handle: string;
  active: boolean;
}

export interface MyBotsBotItemDTO {
  source: 'created' | 'installed' | 'bookmarked';
  botId: string;
  slug: string;
  name: string;
  officialUrl: string;
  summary: string;
  isSummaryMachineTranslated: boolean;
  safetyLevel: SafetyLevel;
  rank: number | null;
  userInstalled: boolean;
}

export interface MyBotsBotListResponseDTO {
  items: MyBotsBotItemDTO[];
  total: number;
  hasMore: boolean;
}

export interface MyBotsDeveloperItemDTO {
  provider: 'x' | 'github';
  handle: string;
  followedAt: string;
  botCount: number;
}

export interface MyBotsDeveloperListResponseDTO {
  items: MyBotsDeveloperItemDTO[];
  total: number;
  hasMore: boolean;
}

export type MyBotsResponseDTO =
  | MyBotsBotListResponseDTO
  | MyBotsDeveloperListResponseDTO;

// ==================== 3. 出站埋点 POST /api/v1/track/outbound ====================

export const OutboundTrackSchema = z.object({
  botId: z.string().min(1),
  sourcePage: z.enum(['board', 'detail']),
  boardType: BoardTypeSchema.optional(),
  rankPosition: z.number().int().positive().nullable().optional(),
  navSource: z.enum(['board', 'search', 'filter', 'external']),
  locale: LocaleSchema,
  sessionId: z.string().max(128).nullable().optional(),
  referrer: z.string().max(500).nullable().optional(),
  isWebdriver: z.boolean().optional(),
});
export type OutboundTrackPayload = z.infer<typeof OutboundTrackSchema>;

// ==================== 4. 投稿 POST /api/v1/submissions ====================

export const CreateSubmissionSchema = z.object({
  url: z.string().url().refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        (url.hostname === 'x.ai' || url.hostname === 'www.x.ai') &&
        !url.username &&
        !url.password &&
        !url.port &&
        !value.includes('?') &&
        !value.includes('#') &&
        /^\/bot\/[^/]+\/?$/.test(url.pathname)
      );
    } catch {
      return false;
    }
  }, {
    message: 'Only HTTPS x.ai/bot/ URLs are accepted',
  }),
  reason: z.string().max(200).optional(),
  citationUrls: z.array(z.string().url()).max(5).optional(),
});

export const SubmissionListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export interface SubmissionListItemDTO {
  id: string;
  submittedUrl: string;
  status: 'pending' | 'approved' | 'rejected' | 'duplicate';
  createdAt: string;
  reviewedAt: string | null;
  botSlug: string | null;
}

export interface SubmissionListResponseDTO {
  items: SubmissionListItemDTO[];
  total: number;
  hasMore: boolean;
}

export interface CreateSubmissionResponseDTO {
  result: 'accepted' | 'duplicate' | 'rejected';
  existingBotSlug?: string;
  submissionId?: string;
  message: string;
}

// ==================== 5. 申诉 POST /api/v1/appeals ====================

export const CreateAppealSchema = z.object({
  botId: z.string().min(1),
  ruleIds: z.array(z.string()).min(1).max(20).refine((ruleIds) => new Set(ruleIds).size === ruleIds.length, {
    message: 'Rule IDs must be unique',
  }),
  reason: z.string().min(10).max(2000),
  contactEmail: z.string().email().optional().or(z.literal('')),
  attachments: z.array(z.string().url()).max(5).optional(),
});

export const AppealListQuerySchema = z.object({
  locale: LocaleSchema.default('en'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export interface AppealListItemDTO {
  id: string;
  botId: string;
  botSlug: string;
  status: 'open' | 'upheld' | 'revised' | 'superseded';
  ruleIds: string[];
  openedAt: string;
  dueAt: string;
  resolvedAt: string | null;
  resolution: string | null;
}

export interface AppealListResponseDTO {
  items: AppealListItemDTO[];
  total: number;
  hasMore: boolean;
}

export interface CreateAppealResponseDTO {
  id: string;
  status: 'open';
  openedAt: string;
  dueAt: string;
}

// ==================== 6. 后台审核提交 POST /api/admin/audit/[reportId] ====================

export const AdminAuditSubmitSchema = z.object({
  stage: z.enum(['initial_a', 'review_b', 'proofread_zh']),
  safetyLevel: SafetyLevelSchema,
  subTags: z.array(z.string()),
  ruleHits: z.array(RuleHitSchema),
  zhProofread: z.boolean(),
  publishNow: z.boolean().optional(),
  note: z.string().max(1000).optional(),
});

// ==================== 7. 后台申诉结案 POST /api/admin/appeals/[id]/resolve ====================

export const AdminAppealResolveSchema = z.object({
  decision: z.enum(['upheld', 'revised']),
  newSafetyLevel: SafetyLevelSchema.optional(), // decision === 'revised' 时必填
  newRuleHits: z.array(RuleHitSchema).optional(),
  resolutionEn: z.string().min(5),
  resolutionZh: z.string().min(5), // 强制双语必填
});

// ==================== 8. 后台批量导入 POST /api/admin/import ====================

export const ImportBotRowSchema = z.object({
  official_url: z.string().url(),
  name: z.string().min(1).max(120),
  summary_en: z.string().min(1).max(140),
  summary_zh: z.string().max(200).optional(),
  author_handle: z.string().optional(),
  author_github: z.string().optional(),
  connectors: z.array(z.string()).min(1),
  has_routine: z.boolean(),
  categories: z.array(z.string()).optional(),
  source: z.enum(['official_marketplace', 'github', 'x', 'submission']),
  citations: z.array(z.string().url()).optional(),
});

// ==================== 9. 个人中心 GET /api/v1/me ====================

export const MeQuerySchema = z.object({
  locale: LocaleSchema.default('en'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export interface MeDTO {
  user: {
    id: string;
    role: 'user' | 'ops' | 'reviewer' | 'admin';
    locale: string;
    createdAt: string;
  };
  identities: { provider: 'x' | 'github'; handle: string; linkedAt: string }[];
  upvotes: {
    items: {
      botId: string;
      slug: string;
      name: string;
      summary: string;
      isSummaryMachineTranslated: boolean;
      safetyLevel: SafetyLevel;
      rank: number | null;
      votedAt: string;
    }[];
    total: number;
    hasMore: boolean;
  };
}

// ==================== 10. 账户删除 DELETE /api/v1/me/account ====================

export const DeleteAccountSchema = z.object({
  confirmation: z.literal('DELETE'),
  sessionId: z.string().uuid(),
});

export interface DeleteAccountResponseDTO {
  deletedAt: string;
  signedOut: true;
}