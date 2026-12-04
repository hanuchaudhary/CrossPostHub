import { type ReactNode, useId, useRef, useState } from "react";

import { IconTriangleFilled } from "@tabler/icons-react";
import { cn } from "cn";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { ProviderStack } from "@/components/post/provider-stack";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import type { SocialProvider } from "@/lib/api/post";
import { getChannel } from "@/lib/constants";
import { earliest } from "@/lib/groups";
import type { Post } from "@/lib/types";

import { useComposer } from "./composer";
import { PostActions } from "./edit-post-dialog";
import { MediaGrid, PostVisual } from "./post-media";

export type PostView = "list" | "cards";

const STATUS = {
  draft: { label: "Draft", tone: "text-muted-foreground" },
  scheduled: { label: "Scheduled", tone: "text-muted-foreground" },
  posting: { label: "Posting…", tone: "text-amber-600 dark:text-amber-400" },
  posted: { label: "Posted", tone: "text-lime-600 dark:text-lime-400" },
  failed: { label: "Failed", tone: "text-destructive" },
};

export const postState = (post: Post) =>
  post.status === "DRAFT"
    ? "draft"
    : post.status === "SUCCESS"
      ? "posted"
      : post.status === "FAILED"
        ? "failed"
        : post.isScheduled &&
            !!post.scheduledFor &&
            new Date(post.scheduledFor).getTime() > Date.now()
          ? "scheduled"
          : "posting";

function statusOf(posts: Post[]) {
  const counts = new Map<keyof typeof STATUS, number>();
  for (const post of posts)
    counts.set(postState(post), (counts.get(postState(post)) ?? 0) + 1);
  if (counts.size === 1) return STATUS[postState(posts[0]!)];
  return {
    label: [...counts]
      .map(([state, count]) => `${count} ${STATUS[state].label.toLowerCase()}`)
      .join(" · "),
    tone: counts.has("failed") ? "text-destructive" : "text-muted-foreground",
  };
}

const nameOf = (post: Post) => getChannel(post.provider)?.name ?? post.provider;

const titleOf = (post: Post) =>
  post.text ||
  (post.mediaKeys.length ? "A picture worth sharing" : "Empty post");

const whenOf = (posts: Post[]) =>
  new Date(earliest(posts)).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

function Channels({ posts }: { posts: Post[] }) {
  if (posts.length === 1) return <span>{nameOf(posts[0]!)}</span>;
  return (
    <span className="flex items-center gap-2">
      <ProviderStack
        providers={[
          ...new Set(
            posts.map(
              (post) =>
                (post.provider === "twitter"
                  ? "x"
                  : post.provider) as SocialProvider
            )
          ),
        ]}
      />
      {posts.length} posts
    </span>
  );
}

const SPRING = { type: "spring", bounce: 0.15, duration: 0.45 } as const;

function ProviderChip({
  post,
  layoutId,
  open,
  className,
}: {
  post: Post;
  layoutId: string;
  open: boolean;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.span
      layoutId={layoutId}
      layoutDependency={open}
      transition={reduceMotion ? { duration: 0 } : SPRING}
      style={{ borderRadius: 6 }}
      className={cn(
        "z-20 grid size-5 shrink-0 place-items-center bg-white ring-1 ring-border",
        className
      )}
    >
      <Icon name={post.provider} size={12} />
    </motion.span>
  );
}

const ROW =
  "relative flex items-center gap-4 rounded-2xl p-1.5 pr-4 transition-colors hover:bg-secondary/40 hover:ring-1 hover:ring-secondary";

function Row({
  posts,
  visual,
  meta,
  opener,
  expanded,
  className,
}: {
  posts: Post[];
  visual: ReactNode;
  meta: ReactNode;
  opener?: ReactNode;
  expanded?: boolean;
  className?: string | false;
}) {
  const status = statusOf(posts);
  return (
    <div className={cn(ROW, className)}>
      {opener}
      {visual}
      <div className="min-w-0 flex-1">
        <p dir="auto" className="truncate text-left text-sm font-medium">
          {titleOf(posts[0]!)}
        </p>
        <div className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {meta}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{whenOf(posts)}</span>
        </div>
      </div>
      <span className="relative z-10 flex shrink-0 items-center">
        <PostActions posts={posts} />
      </span>
      <span className={cn("shrink-0 text-right text-xs", status.tone)}>
        {status.label}
      </span>
      {expanded !== undefined && (
        <IconTriangleFilled
          aria-hidden="true"
          className={cn(
            "size-2 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            expanded && "rotate-180"
          )}
        />
      )}
    </div>
  );
}

function Opener({
  label,
  expanded,
  onClick,
}: {
  label: string;
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
      className="absolute inset-0 z-[1] cursor-pointer rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  );
}

function StackList({
  posts,
  open,
  toggle,
}: {
  posts: Post[];
  open: boolean;
  toggle: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const uid = useId();
  const post = posts[0]!;
  const chip = (item: Post, className?: string) => (
    <ProviderChip
      key={item.id}
      post={item}
      layoutId={`${uid}-${item.id}`}
      open={open}
      className={className}
    />
  );
  const opener = (
    <Opener
      label={`${open ? "Collapse" : "Show"} ${posts.length} posts: ${titleOf(post)}`}
      expanded={open}
      onClick={toggle}
    />
  );
  const row = (item: Post, first: boolean) => (
    <Row
      posts={[item]}
      visual={
        <PostVisual
          post={item}
          badge={chip(item, "absolute -right-1 -bottom-1")}
        />
      }
      meta={<span>{nameOf(item)}</span>}
      opener={first && opener}
      expanded={first ? true : undefined}
      className={!first && "mr-0 pr-10"}
    />
  );
  return (
    <>
      {open ? (
        row(post, true)
      ) : (
        <Row
          posts={posts}
          visual={<PostVisual post={post} badge={null} />}
          meta={
            <span className="flex items-center gap-2">
              <span className="pointer-events-none flex -space-x-1">
                {posts.map((item) => chip(item, "relative"))}
              </span>
              {posts.length} posts
            </span>
          }
          opener={opener}
          expanded={false}
          className="ring-1 ring-border"
        />
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            initial={{ height: 0 }}
            animate={{ height: "auto" }}
            exit={{ height: 0, opacity: 0, overflow: "hidden" }}
            transition={reduceMotion ? { duration: 0 } : SPRING}
          >
            {posts.slice(1).map((item) => (
              <li key={item.id} className="pt-2">
                {row(item, false)}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </>
  );
}

const DIALOG_COLUMNS = [
  { width: "sm:max-w-sm", grid: "md:grid-cols-1" },
  { width: "sm:max-w-2xl", grid: "md:grid-cols-2" },
  { width: "sm:max-w-4xl", grid: "md:grid-cols-3" },
];

export function PostEntry({
  posts,
  view = "list",
}: {
  posts: Post[];
  view?: PostView;
}) {
  const [open, setOpen] = useState(false);
  const openComposer = useComposer();
  const body = useRef<HTMLDivElement>(null);
  const post = posts[0]!;
  const stacked = posts.length > 1;
  const drafts = posts.every((item) => item.status === "DRAFT");
  const status = statusOf(posts);
  const columns = DIALOG_COLUMNS[Math.min(posts.length, 3) - 1]!;
  const opener = (stacked || drafts) && (
    <Opener
      label={
        drafts
          ? `Open draft: ${titleOf(post)}`
          : `See all ${posts.length} posts: ${titleOf(post)}`
      }
      onClick={() => (drafts ? openComposer(undefined, posts) : setOpen(true))}
    />
  );
  if (view === "list")
    return (
      <li className="min-w-0 list-none">
        {stacked && !drafts ? (
          <StackList posts={posts} open={open} toggle={() => setOpen(!open)} />
        ) : (
          <Row
            posts={posts}
            visual={
              <PostVisual post={post} badge={stacked ? null : undefined} />
            }
            meta={<Channels posts={posts} />}
            opener={opener}
            className={stacked && "ring-1 ring-border"}
          />
        )}
      </li>
    );
  return (
    <li className="min-w-0 list-none">
      <article className="relative flex h-full flex-col gap-3 rounded-2xl p-3 ring-1 ring-border transition-colors hover:bg-secondary/40">
        {opener}
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            {!stacked && <Icon name={post.provider} size={14} />}
            <Channels posts={posts} />
          </span>
          <span className={cn("text-right", status.tone)}>{status.label}</span>
        </div>
        <p
          dir="auto"
          className="line-clamp-4 text-sm leading-relaxed break-words whitespace-pre-wrap"
        >
          {titleOf(post)}
        </p>
        <MediaGrid keys={post.mediaKeys} />
        <div className="mt-auto flex min-h-7 items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
          {whenOf(posts)}
          <span className="relative z-10 flex shrink-0 items-center">
            <PostActions posts={posts} />
          </span>
        </div>
      </article>
      {stacked && !drafts && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            initialFocus={body}
            className={cn("gap-5 rounded-2xl p-5", columns.width)}
          >
            <DialogHeader>
              <DialogTitle className="text-base font-medium">
                {posts.length} posts
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                Created together. One for each account.
              </DialogDescription>
            </DialogHeader>
            <div
              ref={body}
              tabIndex={-1}
              className="max-h-[60vh] overflow-y-auto p-1 outline-none"
            >
              <PostCollection
                groups={posts.map((item) => [item])}
                view="cards"
                className={columns.grid}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </li>
  );
}

export function PostCollection({
  groups,
  view = "list",
  className,
}: {
  groups: Post[][];
  view?: PostView;
  className?: string;
}) {
  return (
    <ul
      className={cn(
        view === "cards"
          ? "grid gap-3 md:grid-cols-4"
          : "space-y-2",
        className
      )}
    >
      {groups.map((posts) => (
        <PostEntry
          key={`${view}-${posts.length > 1 ? posts[0]!.groupId : posts[0]!.id}`}
          posts={posts}
          view={view}
        />
      ))}
    </ul>
  );
}
