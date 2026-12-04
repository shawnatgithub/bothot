/** 新闻主题过滤值的共享定义（服务端页面与客户端组件共用）。 */
export type NewsTopicFilter = 'bot' | 'agent' | 'automation' | 'general' | 'all';

const TOPIC_LABEL_KEYS: Record<Exclude<NewsTopicFilter, 'all'>, string> = {
  bot: 'topicBot',
  agent: 'topicAgent',
  automation: 'topicAutomation',
  general: 'topicGeneral',
} as const;

export function topicLabelKey(topic: Exclude<NewsTopicFilter, 'all'>): string {
  return TOPIC_LABEL_KEYS[topic];
}

export const NEWS_TABS: readonly NewsTopicFilter[] = ['all', 'bot', 'agent', 'automation', 'general'];
