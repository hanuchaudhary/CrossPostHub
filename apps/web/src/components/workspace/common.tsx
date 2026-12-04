import LatticeLoader, {
  type LatticeLoaderProps,
} from "@/components/LatticeLoader";
import { CreatePostButton } from "@/components/posts/composer";
import { PostCollection } from "@/components/posts/post-group";
import type {
  PageHeadingProps,
  PostListProps,
  QueryStateProps,
} from "@/lib/types";

import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Icon } from "../ui/icon";
import { Skeleton } from "../ui/skeleton";

export function PageHeading({
  title,
  description,
  children,
}: PageHeadingProps) {
  return (
    <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
      <div className="space-y-1">
        <h1 className="heading">{title}</h1>
        {description && (
          <p className="subheading mt-2 max-w-md!">{description}</p>
        )}
      </div>
      {children}
    </div>
  );
}

export function LoadingIndicator({
  label = "Loading",
  ...props
}: LatticeLoaderProps) {
  return (
    <LatticeLoader
      status="working"
      label={label}
      doneLabel="Done in"
      errorLabel="Failed after"
      pattern="sweep"
      grid={4}
      shape="square"
      doneColor="#22c55e"
      errorColor="#ef4444"
      cellSize={6}
      gap={2}
      fontSize={14}
      step={90}
      idleOpacity={0.15}
      glow={false}
      glowColor=""
      showTimer
      color="currentColor"
      className="text-foreground"
      {...props}
    />
  );
}
export function QueryState({
  pending,
  error,
  retry,
  loadingLabel = "Loading your content",
}: QueryStateProps) {
  if (pending)
    return (
      <section
        role="status"
        aria-label={loadingLabel}
        aria-busy="true"
        className="flex min-w-0 flex-col gap-2"
      >
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton
            key={index}
            aria-hidden="true"
            className="h-[60px] rounded-2xl motion-reduce:animate-none"
          />
        ))}
      </section>
    );

  if (error)
    return (
      <section className="flex min-w-0 flex-col gap-4">
        <Empty role="alert">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon name="link" />
            </EmptyMedia>
            <EmptyTitle className="heading w-full!">
              We couldn’t load this just yet.
            </EmptyTitle>
            <EmptyDescription className="subheading text-xl! max-w-[280px]! mt-4">
              Check that the API is running and try again.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </EmptyContent>
        </Empty>
      </section>
    );
  return null;
}
export function PostList({
  groups,
  view,
  compact = false,
  empty = "Create your first post and start a little momentum.",
}: PostListProps) {
  if (!groups.length)
    return (
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed px-6 py-20 text-center">
        <Icon name="layers" size={32} className="text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{empty}</p>
        <CreatePostButton />
      </div>
    );
  return (
    <PostCollection
      groups={groups.slice(0, compact ? 5 : undefined)}
      view={view}
    />
  );
}
