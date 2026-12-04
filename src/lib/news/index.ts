import 'server-only';

export {
  OfficialNewsItemSchema,
  OfficialNewsViewSchema,
  NewsRefreshResultSchema,
  OFFICIAL_FEEDS,
} from './contracts';
export type {
  NewsApiSourceConfig,
  NewsCandidate,
  NewsCollectionErrorCode,
  NewsRefreshResult,
  NewsSourceResult,
  OfficialFeedSource,
  OfficialNewsItem,
  OfficialNewsView,
} from './contracts';
export {
  getOfficialNews,
  NEWS_STALE_AFTER_MS,
  refreshOfficialNews,
} from './store';
export { NewsCollectionError } from './parser';
export { classifyNewsTopic, resolveNewsTopic } from './topics';
export type { ClassifiedTopic, NewsTopicValue, TopicRule } from './topics';
