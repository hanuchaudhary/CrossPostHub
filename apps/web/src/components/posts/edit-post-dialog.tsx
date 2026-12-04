import { useState } from "react";

import {
  Bin,
  CalendarX,
  PenLine,
  RotateCcw,
} from "@keyline-icons/react/duotone";

import { useConfirm } from "@/components/confirm-dialog";
import {
  localInput,
  MAX_SCHEDULE_DAYS,
  nextHour,
} from "@/components/post/shared";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  deletePost,
  errorMessage,
  retryPost,
  updatePost,
} from "@/lib/api";
import { getChannel } from "@/lib/constants";
import { refreshPosts } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { Post } from "@/lib/types";

import { useComposer } from "./composer";
import { MediaThumb } from "./post-media";

const isEditable = (post: Post) =>
  post.status === "DRAFT" ||
  (post.status === "PENDING" &&
    post.isScheduled &&
    !!post.scheduledFor &&
    new Date(post.scheduledFor).getTime() > Date.now() + 60_000);

export function PostActions({ posts }: { posts: Post[] }) {
  const confirm = useConfirm();
  const openComposer = useComposer();
  const [editing, setEditing] = useState(false);
  const post = posts[0]!;
  const draft = posts.every((item) => item.status === "DRAFT");
  if (posts.length > 1 && !draft) return null;
  if (post.status === "FAILED")
    return (
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0"
        onClick={() =>
          void confirm({
            title: "Retry this post?",
            description:
              "Check the platform before retrying. If the post is already there, retrying will publish it twice.",
            confirmLabel: "Retry",
            onConfirm: async () => {
              try {
                await retryPost(post.id);
                toast.success("Posting again");
                await refreshPosts();
              } catch (error) {
                toast.error(errorMessage(error));
                throw error;
              }
            },
          })
        }
      >
        <RotateCcw />
        Retry
      </Button>
    );
  if (!isEditable(post)) return null;
  const cancel = () =>
    void confirm({
      title: draft ? "Delete this draft?" : "Cancel this post?",
      description: draft
        ? "The draft will be removed."
        : `It won't be posted to ${getChannel(post.provider)?.name ?? post.provider}.`,
      confirmLabel: draft ? "Delete draft" : "Cancel post",
      cancelLabel: "Keep it",
      destructive: true,
      onConfirm: async () => {
        try {
          await Promise.all(posts.map((item) => deletePost(item.id)));
          toast.success(draft ? "Draft deleted" : "Post cancelled");
          await refreshPosts();
        } catch (error) {
          toast.error(errorMessage(error));
          throw error;
        }
      },
    });
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Edit post"
        title="Edit"
        onClick={() =>
          draft ? openComposer(undefined, posts) : setEditing(true)
        }
      >
        <PenLine />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={draft ? "Delete draft" : "Cancel post"}
        title={draft ? "Delete draft" : "Cancel post"}
        onClick={cancel}
      >
        {draft ? <Bin /> : <CalendarX />}
      </Button>
      {editing && (
        <EditPostDialog post={post} close={() => setEditing(false)} />
      )}
    </span>
  );
}

function EditPostDialog({ post, close }: { post: Post; close: () => void }) {
  const [text, setText] = useState(post.text ?? "");
  const [mediaKeys, setMediaKeys] = useState(post.mediaKeys);
  const [when, setWhen] = useState(() =>
    localInput(post.scheduledFor ? new Date(post.scheduledFor) : nextHour())
  );
  const [saving, setSaving] = useState(false);
  const [bounds] = useState(() => ({
    min: new Date(),
    max: new Date(Date.now() + MAX_SCHEDULE_DAYS * 86_400_000),
  }));

  async function save() {
    const changes: Parameters<typeof updatePost>[1] = {};
    if (text !== (post.text ?? "")) changes.text = text;
    if (mediaKeys.length !== post.mediaKeys.length)
      changes.mediaKeys = mediaKeys;
    const scheduledAt = new Date(when).toISOString();
    if (scheduledAt !== new Date(post.scheduledFor!).toISOString())
      changes.scheduledAt = scheduledAt;
    if (!Object.keys(changes).length) return close();
    setSaving(true);
    try {
      await updatePost(post.id, changes);
      toast.success("Post updated");
      await refreshPosts();
      close();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <DialogContent className="gap-5 rounded-2xl p-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-medium">
            Edit scheduled post
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {getChannel(post.provider)?.name ?? post.provider}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="edit-post-text">Caption</Label>
          <Textarea
            id="edit-post-text"
            dir="auto"
            value={text}
            disabled={saving}
            onChange={(event) => setText(event.target.value)}
            className="min-h-32"
          />
        </div>
        {mediaKeys.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {mediaKeys.map((key) => (
              <li key={key} className="relative">
                <MediaThumb mediaKey={key} className="size-16 rounded-lg" />
                <Button
                  variant="secondary"
                  size="icon-xs"
                  aria-label="Remove media"
                  disabled={saving}
                  className="absolute -top-1.5 -right-1.5 rounded-full"
                  onClick={() =>
                    setMediaKeys((keys) => keys.filter((item) => item !== key))
                  }
                >
                  <Icon name="close" size={10} />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-2">
          <Label>When</Label>
          <DateTimePicker
            aria-label="Scheduled time"
            value={when}
            onChange={setWhen}
            min={bounds.min}
            max={bounds.max}
          />
        </div>
        <DialogFooter>
          <Button variant="secondary" disabled={saving} onClick={close}>
            Close
          </Button>
          <Button
            variant="primary"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
