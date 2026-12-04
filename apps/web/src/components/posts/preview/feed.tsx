import type { ReactNode } from "react";

import {
  Bookmark,
  Globe2,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Repeat2,
  Send,
  Share,
  Star,
  ThumbsUp,
} from "lucide-react";

import { cn } from "@/lib/utils";

import {
  type PostPreviewProps,
  PreviewAction,
  PreviewAvatar,
  PreviewCaption,
} from "./common";
import { PreviewMedia } from "./media";

const handleOf = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9_]/g, "") || "yourhandle";

const EMPTY = (
  <p className="px-3 pb-6 text-xs text-neutral-400">
    Your next idea goes here…
  </p>
);

function Feed({
  label,
  platform,
  author,
  text,
  files,
  subtitle,
  limit,
  className,
  footer,
}: PostPreviewProps & {
  label: string;
  platform: "threads" | "bluesky" | "mastodon" | "facebook";
  subtitle: ReactNode;
  limit?: number;
  className?: string;
  footer: ReactNode;
}) {
  return (
    <article
      aria-label={`${label} post preview`}
      className={cn(
        "overflow-hidden rounded-xl border border-neutral-200 bg-white text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100",
        className
      )}
    >
      <header className="flex items-center gap-2.5 p-3">
        <PreviewAvatar author={author} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">{author.name}</p>
          <p className="flex items-center gap-1 truncate text-[11px] text-neutral-500">
            {subtitle}
          </p>
        </div>
        <MoreHorizontal size={18} className="text-neutral-500" />
      </header>
      {text && (
        <PreviewCaption text={text} limit={limit} className="px-3 pb-3" />
      )}
      {!text && !files.length && EMPTY}
      <PreviewMedia files={files} platform={platform} />
      <footer
        aria-hidden="true"
        className="flex items-center justify-between gap-2 px-4 py-3 text-neutral-500"
      >
        {footer}
      </footer>
    </article>
  );
}

export function ThreadsPreview(props: PostPreviewProps) {
  return (
    <Feed
      {...props}
      label="Threads"
      platform="threads"
      limit={500}
      subtitle={`@${handleOf(props.author.name)} · now`}
      className="rounded-2xl dark:bg-[#101010]"
      footer={
        <span className="flex gap-5">
          <Heart size={18} />
          <MessageCircle size={18} />
          <Repeat2 size={19} />
          <Send size={17} />
        </span>
      }
    />
  );
}

export function BlueskyPreview(props: PostPreviewProps) {
  return (
    <Feed
      {...props}
      label="Bluesky"
      platform="bluesky"
      limit={300}
      subtitle={`@${handleOf(props.author.name)}.bsky.social · now`}
      className="dark:bg-[#161e27] [&_span]:text-[#1083fe]"
      footer={
        <>
          <MessageCircle size={16} />
          <Repeat2 size={17} />
          <Heart size={16} />
          <Bookmark size={16} />
          <Share size={16} />
        </>
      }
    />
  );
}

export function MastodonPreview(props: PostPreviewProps) {
  return (
    <Feed
      {...props}
      label="Mastodon"
      platform="mastodon"
      limit={500}
      subtitle={`@${handleOf(props.author.name)}@mastodon.social · now`}
      className="rounded-md dark:bg-[#191b22] [&_span]:text-[#6364ff]"
      footer={
        <>
          <MessageCircle size={16} />
          <Repeat2 size={17} />
          <Star size={16} />
          <Bookmark size={16} />
          <MoreHorizontal size={16} />
        </>
      }
    />
  );
}

export function FacebookPreview(props: PostPreviewProps) {
  return (
    <Feed
      {...props}
      label="Facebook"
      platform="facebook"
      subtitle={
        <>
          Just now · <Globe2 size={10} />
        </>
      }
      className="rounded-lg dark:bg-[#242526]"
      footer={
        <>
          <PreviewAction icon={<ThumbsUp size={16} />}>Like</PreviewAction>
          <PreviewAction icon={<MessageCircle size={16} />}>
            Comment
          </PreviewAction>
          <PreviewAction icon={<Share size={16} />}>Share</PreviewAction>
        </>
      }
    />
  );
}
