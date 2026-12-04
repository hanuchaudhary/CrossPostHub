import { type ReactNode, useState } from "react";

import { Play } from "@keyline-icons/react/duotone";
import { cn } from "cn";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { isVideoKey, mediaUrl } from "@/lib/api";
import type { Post } from "@/lib/types";

export function MediaThumb({
  mediaKey,
  className,
  playable,
}: {
  mediaKey: string;
  className?: string;
  playable?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const video = isVideoKey(mediaKey);
  return (
    <span
      className={cn(
        "relative block overflow-hidden bg-secondary ring-1 ring-border",
        className
      )}
    >
      {broken ? (
        <span className="grid size-full place-items-center text-muted-foreground">
          <Icon name="image" size={16} />
        </span>
      ) : video ? (
        <video
          src={`${mediaUrl(mediaKey)}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      ) : (
        <img
          src={mediaUrl(mediaKey)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      )}
      {video &&
        !broken &&
        (playable ? (
          <VideoPlayer mediaKey={mediaKey} />
        ) : (
          <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[9px] text-white backdrop-blur-sm">
            Video
          </span>
        ))}
    </span>
  );
}

function VideoPlayer({ mediaKey }: { mediaKey: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Play video"
        onClick={() => {
          setFailed(false);
          setOpen(true);
        }}
        className="absolute inset-0 z-10 grid cursor-pointer place-items-center outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="grid size-6 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm">
          <Play className="size-3.5" />
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-3 rounded-2xl p-3 pt-12 sm:max-w-2xl">
          <DialogTitle className="sr-only">Video</DialogTitle>
          <DialogDescription className="sr-only">
            Video attached to this post.
          </DialogDescription>
          <video
            src={mediaUrl(mediaKey)}
            controls
            autoPlay
            playsInline
            onError={() => setFailed(true)}
            className="max-h-[75dvh] w-full rounded-xl bg-black"
          />
          {failed && (
            <p role="status" className="text-sm text-muted-foreground">
              This browser cannot play this video.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function PostVisual({
  post,
  className,
  badge,
}: {
  post: Post;
  className?: string;
  badge?: ReactNode;
}) {
  const [first] = post.mediaKeys;
  if (!first && badge === undefined)
    return (
      <span
        className={cn(
          "grid size-14 shrink-0 place-items-center rounded-xl bg-secondary",
          className
        )}
      >
        <Icon name={post.provider} size={22} />
      </span>
    );
  return (
    <span className={cn("relative size-14 shrink-0", className)}>
      {first ? (
        <MediaThumb
          mediaKey={first}
          playable
          className="size-full rounded-xl"
        />
      ) : (
        <span className="grid size-full place-items-center rounded-xl bg-secondary text-muted-foreground">
          <Icon name={badge === null ? "layers" : "image"} size={20} />
        </span>
      )}
      {badge === undefined ? (
        <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-md bg-white ring-1 ring-border">
          <Icon name={post.provider} size={12} />
        </span>
      ) : (
        badge
      )}
      {post.mediaKeys.length > 1 && (
        <span className="absolute top-1 right-1 rounded-full bg-black/60 px-1.5 text-[10px] leading-4 text-white tabular-nums backdrop-blur-sm">
          +{post.mediaKeys.length - 1}
        </span>
      )}
    </span>
  );
}

export function MediaGrid({ keys }: { keys: string[] }) {
  if (!keys.length) return null;
  const shown = keys.slice(0, 4);
  return (
    <div
      className={cn(
        "grid aspect-video w-full max-w-sm gap-1.5",
        shown.length > 1 && "grid-cols-2",
        shown.length > 2 && "grid-rows-2"
      )}
    >
      {shown.map((key, index) => (
        <span
          key={key}
          className={cn(
            "relative min-h-0 min-w-0",
            shown.length === 3 && index === 0 && "row-span-2"
          )}
        >
          <MediaThumb
            mediaKey={key}
            playable
            className="size-full rounded-xl"
          />
          {index === 3 && keys.length > 4 && (
            <span className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-xl bg-black/50 text-sm text-white tabular-nums">
              +{keys.length - 4}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}
