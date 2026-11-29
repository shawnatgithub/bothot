import type { BotDetailDTO } from '@/types/api-contract';

export const AUDIT_RULE_IDS = [
  'R-01', 'R-02', 'R-03', 'R-04', 'R-05',
  'G-01', 'G-02', 'G-03', 'G-04',
  'Y-01', 'Y-02', 'Y-03', 'Y-04', 'Y-05', 'Y-06',
] as const;

export function botDetailFixture(
  overrides: Partial<BotDetailDTO> = {},
): BotDetailDTO {
  return {
    id: 'bot-1',
    slug: 'example-bot',
    name: 'Example Bot',
    officialUrl: 'https://x.ai/bot/example',
    status: 'active',
    archivedAt: null,
    authorHandle: 'ExampleAuthor',
    categories: [
      { key: 'dev', name: 'Development' },
      { key: 'office', name: 'Office Assistant' },
    ],
    rankings: {
      allTime: 4,
      new: 2,
      trending: null,
      bestHistoricalRank: 2,
    },
    summary: 'Coordinates development work and summarizes public repository activity.',
    isSummaryMachineTranslated: false,
    rawUpvotes: 7,
    userUpvoted: false,
    userBookmarked: false,
    userInstalled: false,
    safetyCard: {
      safetyLevel: 'yellow',
      subTags: ['approval_declared', 'has_routine', 'also_R-01'],
      auditMode: 'manual',
      scannedAt: '2026-11-25T10:30:00.000Z',
      zhProofread: true,
      fallbackToEnglish: false,
      ruleHits: [
        { ruleId: 'R-01', evidence: 'English R-01 evidence' },
        { ruleId: 'Y-02', evidence: 'English Y-02 evidence' },
      ],
      permissions: [
        { connectorKey: 'github', name: 'GitHub', scope: 'write' },
        { connectorKey: 'gmail', name: 'Gmail', scope: 'read' },
        { connectorKey: 'slack', name: 'Slack', scope: 'send' },
      ],
    },
    citations: {
      githubCount: 1,
      xCount: 1,
      xDataCutoffDate: '2026-11-24',
      items: [
        {
          sourceType: 'github',
          sourceUrl: 'https://github.com/example/awesome-bots',
          citerHandle: 'repo-author',
          citedAt: '2026-11-24T08:00:00.000Z',
          isManual: true,
        },
        {
          sourceType: 'x',
          sourceUrl: 'https://x.com/example/status/123',
          citerHandle: 'post-author',
          citedAt: '2026-11-23T08:00:00.000Z',
          isManual: false,
        },
      ],
    },
    appeals: {
      authorVerification: 'unauthenticated',
      canAppeal: false,
      cooldownUntil: null,
      activeAppeal: null,
      publicHistory: [],
    },
    ...overrides,
  };
}
