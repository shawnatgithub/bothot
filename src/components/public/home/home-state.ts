export type HomeStateTone = 'stale' | 'empty' | 'unavailable';

export interface HomeStateView {
  tone: HomeStateTone;
  message: string;
  showRetry: boolean;
}

export interface HomeStateLabels {
  empty: string;
  unavailable: string;
  stale: string;
}

/**
 * 首页数据块的三态判定：失败优先于空，空优先于降级提示；只有在数据完好且有行时
 * 才不渲染状态面板。stale 只作说明，不提供 Retry——重试已在取数时发生。
 */
export function resolveHomeState(input: {
  hasRows: boolean;
  data: { updatedAtUtc: string } | null;
  stale: boolean;
  unavailable: boolean;
  labels: HomeStateLabels;
  formatDate?: (iso: string) => string;
}): HomeStateView | null {
  if (input.unavailable || input.data === null) {
    return { tone: 'unavailable', message: input.labels.unavailable, showRetry: true };
  }
  if (!input.hasRows) {
    return { tone: 'empty', message: input.labels.empty, showRetry: true };
  }
  if (input.stale) {
    const date = input.formatDate
      ? input.formatDate(input.data.updatedAtUtc)
      : input.data.updatedAtUtc.slice(0, 10);
    return {
      tone: 'stale',
      message: input.labels.stale.replace('{date}', date),
      showRetry: false,
    };
  }
  return null;
}
