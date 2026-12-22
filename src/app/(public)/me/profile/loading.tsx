import { RouteSkeleton } from '@/components/loading/route-skeleton';
import { CardSkeleton, PageTitleSkeleton } from '@/components/loading/shapes';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * The stats home's shape while it loads (#690): the name and the gear, the
 * tabs, the sport's banner, then the level's card and one more.
 */
export default function Loading() {
  return (
    <RouteSkeleton className="bg-bg-page flex-1">
      <div className="gap-section in-shell:p-0 mx-auto flex w-full max-w-2xl flex-col px-4 py-6 md:px-6 md:py-10">
        <PageTitleSkeleton size="md" />
        <Skeleton className="h-11 w-48 rounded-lg" />
        <Skeleton className="h-28 w-full rounded-[14px]" />
        <CardSkeleton lines={3} />
        <CardSkeleton lines={2} />
      </div>
    </RouteSkeleton>
  );
}
