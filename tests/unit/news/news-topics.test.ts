import { describe, expect, it } from 'vitest';
import { classifyNewsTopic, resolveNewsTopic } from '@/lib/news/topics';

describe('classifyNewsTopic', () => {
  it('classifies bot stories', () => {
    expect(classifyNewsTopic('Grok bot marketplace adds new chatbots')).toMatchObject({
      topic: 'bot',
      keywords: expect.arrayContaining(['grok', 'bot', 'chatbot']),
    });
  });

  it('classifies agent stories', () => {
    expect(classifyNewsTopic('OpenAI launches autonomous agent platform').topic).toBe('agent');
    expect(classifyNewsTopic('Agentic workflows with copilots', 'multi-agent orchestration').topic).toBe('agent');
  });

  it('classifies automation stories', () => {
    expect(classifyNewsTopic('No-code workflow automation platform raises funding').topic).toBe('automation');
    expect(classifyNewsTopic('企业级 RPA 与工作流自动化', '自动化测试').topic).toBe('automation');
  });

  it('falls back to general when no topic keyword matches', () => {
    expect(classifyNewsTopic('New GPU datacenter investment announced').topic).toBe('general');
    expect(classifyNewsTopic('', '').topic).toBe('general');
  });

  it('prefers bot on ties between bot and agent', () => {
    const result = classifyNewsTopic('Agent bot framework', 'bot agent');
    expect(result.topic).toBe('bot');
  });

  it('collects all matched keyword labels deterministically', () => {
    const { keywords } = classifyNewsTopic('Chatbot agent automation', 'workflow');
    expect(keywords).toEqual(['agent', 'automation', 'chatbot', 'workflow']);
  });

  it('recognizes Chinese keyword rules', () => {
    expect(classifyNewsTopic('智能体平台发布新聊天机器人').topic).toBe('bot');
    expect(classifyNewsTopic('智能体平台发布').topic).toBe('agent');
  });
});

describe('resolveNewsTopic', () => {
  it('keeps a classified topic regardless of source focus', () => {
    expect(resolveNewsTopic('automation', 'agent')).toBe('automation');
  });

  it('uses the source focus as fallback for general items', () => {
    expect(resolveNewsTopic('general', 'agent')).toBe('agent');
    expect(resolveNewsTopic('general', null)).toBe('general');
    expect(resolveNewsTopic('general', undefined)).toBe('general');
  });
});
