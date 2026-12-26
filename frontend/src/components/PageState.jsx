import { ErrorBox, PageHeader, Skeleton } from '@/components/ui/misc';

/** The one loading / error screen a page uses while its data is not there. */
export function PageState({ title, query }) {
  return (
    <>
      <PageHeader title={title} />
      {query.isError ? <ErrorBox error={query.error} /> : <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-72" /></div>}
    </>
  );
}

/** Keeps a page header (and its Save button) on screen while a long list scrolls underneath. */
export const StickyHeader = (props) => (
  <div className="sticky top-0 z-20 -mx-4 bg-background px-4 pt-3 sm:-mx-6 sm:px-6"><PageHeader {...props} /></div>
);
