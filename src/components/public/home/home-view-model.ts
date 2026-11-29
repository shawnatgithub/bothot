export function getPreviewItems<T>(items: readonly T[] | null, limit: number): T[] {
  return items?.slice(0, Math.max(0, limit)) ?? [];
}
