export function shouldFetchInitialBoardData(
  started: boolean,
  initialData: unknown,
  initialError: unknown,
): boolean {
  return !started && initialData === null && initialError === null;
}
