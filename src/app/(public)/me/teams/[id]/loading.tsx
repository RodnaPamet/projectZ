import { RouteSkeleton } from '@/components/loading/route-skeleton';
import { PageTitleSkeleton } from '@/components/loading/shapes';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * /me/teams/{id} (#751): shaped like `TeamPage`: the team's name, the half
 * pitch, the bench and the chat button.
 */
export default function Loading() {
  return (
    <RouteSkeleton className="bg-bg-page safe-area-x flex flex-1 flex-col">
      <div className="gap-section mx-auto flex w-full max-w-2xl flex-1 flex-col py-6">
        <PageTitleSkeleton size="md" />
        <Skeleton className="mx-auto aspect-[68/53] w-full max-w-lg rounded-xl" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-14 w-full rounded-lg" />
        <Skeleton className="h-10 w-40" />
      </div>
    </RouteSkeleton>
  );
}
