import { SquareSkeleton } from '@/components/public/square/square-states';

export default function SquareLoading() {
  return (
    <div className="min-w-0 bg-app-bg pb-12">
      <div className="border-b border-app-border bg-app-surface">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div aria-hidden="true" className="h-4 w-36 rounded bg-app-surface-subtle motion-safe:animate-pulse" />
          <div aria-hidden="true" className="mt-3 h-10 w-64 max-w-full rounded bg-app-surface-subtle motion-safe:animate-pulse" />
          <div aria-hidden="true" className="mt-3 h-5 w-full max-w-xl rounded bg-app-surface-subtle motion-safe:animate-pulse" />
        </div>
      </div>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <SquareSkeleton />
      </div>
    </div>
  );
}
