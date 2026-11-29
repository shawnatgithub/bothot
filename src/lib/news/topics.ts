/**
 * 新闻主题分类：纯函数，无 server-only，可单元测试。
 *
 * 主题判定规则：按 bot / agent / automation 三组关键词打分，
 * 得分最高者胜出（并列时按 bot > agent > automation 优先级）；
 * 三组均无命中时归入 general。keywords 汇总全部命中标签，写入
 * NewsArticle.keywords 供后台检索。
 */
export type NewsTopicValue = 'bot' | 'agent' | 'automation' | 'general';

export interface TopicRule {
  readonly topic: Exclude<NewsTopicValue, 'general'>;
  readonly label: string;
  readonly pattern: RegExp;
}

const TOPIC_PRIORITY: Readonly<Record<Exclude<NewsTopicValue, 'general'>, number>> = {
  bot: 3,
  agent: 2,
  automation: 1,
};

const RULES: readonly TopicRule[] = [
  { topic: 'bot', label: 'bot', pattern: /\bbots?\b/i },
  { topic: 'bot', label: 'chatbot', pattern: /\bchatbots?\b/i },
  { topic: 'bot', label: 'grok', pattern: /\bgrok\b/i },
  { topic: 'bot', label: 'slackbot', pattern: /\bslackbots?\b/i },
  { topic: 'bot', label: '机器人', pattern: /机器人/ },
  { topic: 'agent', label: 'agent', pattern: /\bagents?\b/i },
  { topic: 'agent', label: 'agentic', pattern: /\bagentic\b/i },
  { topic: 'agent', label: 'copilot', pattern: /\bcopilots?\b/i },
  { topic: 'agent', label: 'multi-agent', pattern: /\bmulti[- ]agents?\b/i },
  { topic: 'agent', label: '智能体', pattern: /智能体/ },
  { topic: 'automation', label: 'automation', pattern: /\bautomations?\b/i },
  { topic: 'automation', label: 'automate', pattern: /\bautomat(?:e|es|ed|ing)\b/i },
  { topic: 'automation', label: 'workflow', pattern: /\bworkflows?\b/i },
  { topic: 'automation', label: 'rpa', pattern: /\brpa\b/i },
  { topic: 'automation', label: 'no-code', pattern: /\bno[- ]code\b/i },
  { topic: 'automation', label: '自动化', pattern: /自动化/ },
  { topic: 'automation', label: '工作流', pattern: /工作流/ },
];

export interface ClassifiedTopic {
  readonly topic: NewsTopicValue;
  readonly keywords: readonly string[];
}

export function classifyNewsTopic(title: string, summary: string = ''): ClassifiedTopic {
  const text = `${title} ${summary}`;
  const keywords = new Set<string>();
  const scores: Record<Exclude<NewsTopicValue, 'general'>, number> = {
    bot: 0,
    agent: 0,
    automation: 0,
  };

  for (const rule of RULES) {
    const matches = text.match(new RegExp(rule.pattern.source, `${rule.pattern.flags.replace('g', '')}g`));
    if (!matches) continue;
    keywords.add(rule.label);
    scores[rule.topic] += matches.length;
  }

  const ranked = (Object.keys(scores) as Array<Exclude<NewsTopicValue, 'general'>>)
    .filter((topic) => scores[topic] > 0)
    .sort((left, right) => scores[right] - scores[left] || TOPIC_PRIORITY[right] - TOPIC_PRIORITY[left]);

  return {
    topic: ranked[0] ?? 'general',
    keywords: [...keywords].sort((left, right) => left.localeCompare(right)),
  };
}

/**
 * 聚合主题兜底：分类结果为 general 且订阅源声明了主话题时，
 * 采用订阅源主话题，避免聚焦源的文章散落到 general。
 */
export function resolveNewsTopic(classified: NewsTopicValue, topicFocus: NewsTopicValue | null | undefined): NewsTopicValue {
  if (classified !== 'general' || !topicFocus) return classified;
  return topicFocus;
}
