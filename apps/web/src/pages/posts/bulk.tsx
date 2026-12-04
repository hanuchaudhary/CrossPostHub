import { useEffect, useRef, useState } from "react";

import { Bin } from "@keyline-icons/react/duotone";
import { useMutation } from "@tanstack/react-query";
import { cn } from "cn";

import { PLATFORM_RULES, PLATFORMS } from "@repo/shared/platforms";
import { exceedsPostLimits, getPlan } from "@repo/shared/pricing";

import {
  AccountPicker,
  Counter,
  formatWhen,
  localInput,
  MAX_SCHEDULE_DAYS,
  nextHour,
  Segment,
} from "@/components/post/shared";
import { useConnections } from "@/components/post/use-social";
import {
  MEDIA_ACCEPT,
  useMediaUploads,
  validateAttachments,
  validatePlatformMedia,
} from "@/components/posts/media-upload";
import { MediaFile } from "@/components/posts/preview/media";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createPost, deleteMedia, errorMessage, uploadMedia } from "@/lib/api";
import type { SocialConnection } from "@/lib/api/post";
import {
  addFiles,
  addRows,
  type BulkItem,
  bulkRows,
  bulkTimes,
  missingFiles,
} from "@/lib/bulk";
import { queries, queryClient, refreshPosts } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { Platform } from "@/lib/types";

import { PageLayout } from "../page-layout";

const GAPS = [
  { id: "180", label: "3 hours" },
  { id: "720", label: "12 hours" },
  { id: "1440", label: "1 day" },
  { id: "2880", label: "2 days" },
  { id: "custom", label: "Custom" },
] as const;

const UNITS = [
  { id: "60", label: "hours" },
  { id: "1440", label: "days" },
] as const;

const NO_CONNECTIONS: SocialConnection[] = [];

const platformOf = (provider: string): Platform | null => {
  const id = provider === "x" ? "twitter" : provider;
  return (PLATFORMS as readonly string[]).includes(id)
    ? (id as Platform)
    : null;
};

const newId = () => crypto.randomUUID();

export default function BulkPage() {
  const { data: connections = NO_CONNECTIONS } = useConnections();
  const publishable = connections.filter((item) => platformOf(item.provider));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [items, setItems] = useState<BulkItem[]>([]);
  const [start, setStart] = useState(() => localInput(nextHour()));
  const [gap, setGap] = useState<(typeof GAPS)[number]["id"]>("1440");
  const [every, setEvery] = useState("6");
  const [unit, setUnit] = useState<(typeof UNITS)[number]["id"]>("60");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [over, setOver] = useState(false);
  const mediaInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const uploads = useMediaUploads(uploadMedia, deleteMedia);

  useEffect(() => {
    const used = new Set(items.flatMap((item) => item.files));
    for (const file of uploads.entries.keys())
      if (!used.has(file)) uploads.release(file);
    uploads.start([...used]);
  }, [items, uploads]);

  const targets = publishable.filter((item) => selected.has(item.id));
  const providers = [
    ...new Set(targets.map((item) => platformOf(item.provider)!)),
  ];
  const limit = Math.min(
    ...providers.map((id) => PLATFORM_RULES[id].text),
    PLATFORM_RULES.facebook.text
  );
  const gapMinutes =
    gap === "custom" ? Math.round(Number(every) * Number(unit)) : Number(gap);
  const times = bulkTimes(items, new Date(start), gapMinutes);

  function problemOf(item: BulkItem, time: Date | null) {
    if (!(gapMinutes > 0)) return "Choose how far apart to post.";
    const missing = missingFiles(item);
    if (missing.length) return `Add the file ${missing.join(", ")}.`;
    if (!item.text.trim() && !item.files.length)
      return "Add a caption or media.";
    if (item.text.length > limit) return "The caption is too long.";
    for (const platform of providers) {
      const issue = validatePlatformMedia(platform, item.files);
      if (issue) return issue;
    }
    if (!time)
      return "The date in the CSV isn’t readable. Use 2026-12-31 09:00.";
    const ahead = time.getTime() - Date.now();
    if (ahead <= 0) return "This time is in the past.";
    if (ahead > MAX_SCHEDULE_DAYS * 86_400_000)
      return `This is more than ${MAX_SCHEDULE_DAYS} days ahead.`;
  }

  const problems = items.map((item, index) => problemOf(item, times[index]!));
  const blocked = problems.filter(Boolean).length;
  const uploading = items.some((item) =>
    item.files.some((file) => uploads.entries.get(file)?.status !== "uploaded")
  );

  const change = (id: string, patch: Partial<BulkItem>) =>
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );

  function receive(files: File[]) {
    const valid = files.filter((file) => {
      const issue = validateAttachments([file]);
      if (issue) toast.error(issue);
      return !issue;
    });
    setItems((current) => addFiles(current, valid, newId));
  }

  async function importCsv(file: File) {
    try {
      const rows = bulkRows(await file.text());
      if (!rows.length) throw new Error("That CSV has no rows.");
      setItems((current) => addRows(current, rows, newId));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  const schedule = useMutation({
    mutationFn: async () => {
      const [posts, subscription] = await Promise.all([
        queryClient.fetchQuery({ ...queries.posts(), staleTime: 0 }),
        queryClient.fetchQuery({ ...queries.subscription(), staleTime: 0 }),
      ]);
      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const monthly = posts.filter(
        (post) =>
          post.status !== "DRAFT" && new Date(post.createdAt) >= monthStart
      );
      const adding = items.length * targets.length;
      if (
        exceedsPostLimits(
          getPlan(subscription.subscription?.planId),
          monthly.length + adding,
          monthly.filter((post) => post.isScheduled).length + adding
        )
      )
        throw new Error(
          `These ${adding} posts go over your monthly limit. Remove some, or compare plans in Billing.`
        );
      const failed: Record<string, string> = {};
      let done = 0;
      for (const [index, item] of items.entries()) {
        try {
          const mediaKeys = uploads.keys(item.files);
          uploads.retain(item.files);
          await createPost({
            text: item.text.trim(),
            mediaKeys,
            providers,
            connectionIds: targets.map((target) => target.id),
            scheduleAt: times[index]!.toISOString(),
          });
          done++;
          setItems((current) =>
            current.filter((other) => other.id !== item.id)
          );
        } catch (error) {
          failed[item.id] = errorMessage(error);
          change(item.id, { date: localInput(times[index]!) });
        }
      }
      return { done, failed };
    },
    onMutate: () => setErrors({}),
    onSuccess: ({ done, failed }) => {
      setErrors(failed);
      const left = Object.keys(failed).length;
      if (left)
        toast.error(`${done} scheduled, ${left} failed. Try those again.`);
      else toast.success(`Scheduled ${done} post${done === 1 ? "" : "s"}`);
      void refreshPosts();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const busy = schedule.isPending;

  return (
    <PageLayout
      title="Bulk post"
      description="Drop your media or a CSV, then spread the posts over time."
    >
      <fieldset
        disabled={busy}
        className="grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div className="order-2 min-w-0 space-y-6 lg:order-1">
          <section
            className={cn(
              "flex flex-col items-center gap-3 rounded-3xl border border-dashed px-6 py-10 text-center transition-colors",
              over && "border-primary bg-primary/10"
            )}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              if (busy) return;
              const files = Array.from(event.dataTransfer.files);
              for (const file of files)
                if (/\.csv$/i.test(file.name)) void importCsv(file);
              receive(files.filter((file) => !/\.csv$/i.test(file.name)));
            }}
          >
            <Icon name="image" size={28} className="text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Drop photos, videos or a CSV. Each file becomes one post.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="secondary"
                onClick={() => mediaInput.current?.click()}
              >
                Choose media
              </Button>
              <Button
                variant="outline"
                onClick={() => csvInput.current?.click()}
              >
                Import CSV
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              CSV columns: caption, file (optional, separate several with ;),
              date (optional, like 2026-12-31 09:00).
            </p>
            <input
              ref={mediaInput}
              type="file"
              multiple
              accept={MEDIA_ACCEPT}
              className="sr-only"
              aria-label="Select media"
              onChange={(event) => {
                receive(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
            <input
              ref={csvInput}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Select CSV"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importCsv(file);
                event.target.value = "";
              }}
            />
          </section>

          {items.length > 0 && (
            <ul className="space-y-3">
              {items.map((item, index) => {
                const issue = errors[item.id] ?? problems[index];
                const time = times[index];
                return (
                  <li
                    key={item.id}
                    className="flex flex-col gap-3 rounded-2xl p-3 ring-1 ring-border sm:flex-row"
                  >
                    {item.files.length > 0 && (
                      <div className="flex w-full shrink-0 flex-wrap content-start gap-1.5 sm:w-40">
                        {item.files.map((file) => {
                          const upload = uploads.entries.get(file);
                          return (
                            <span
                              key={`${file.name}-${file.size}`}
                              className="relative size-[4.75rem] overflow-hidden rounded-lg bg-secondary"
                            >
                              <MediaFile
                                file={file}
                                controls={false}
                                className="size-full"
                              />
                              {upload?.status !== "uploaded" && (
                                <button
                                  type="button"
                                  disabled={upload?.status !== "error"}
                                  onClick={() => uploads.retry(file)}
                                  className="absolute inset-0 grid place-items-center bg-black/55 text-xs text-white tabular-nums"
                                >
                                  {upload?.status === "error"
                                    ? "Retry"
                                    : `${upload?.progress ?? 0}%`}
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-2">
                      <Textarea
                        aria-label={`Caption for post ${index + 1}`}
                        placeholder="Write a caption…"
                        dir="auto"
                        value={item.text}
                        onChange={(event) =>
                          change(item.id, { text: event.target.value })
                        }
                        className="min-h-20"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="tabular-nums">
                          {time ? formatWhen(time.toISOString()) : "No time"}
                          {item.date && (
                            <>
                              {" · fixed time · "}
                              <button
                                type="button"
                                className="cursor-pointer underline underline-offset-2 hover:text-foreground"
                                onClick={() =>
                                  change(item.id, { date: undefined })
                                }
                              >
                                Use spacing
                              </button>
                            </>
                          )}
                        </span>
                        <Counter value={item.text.length} max={limit} />
                      </div>
                      {issue && (
                        <p role="alert" className="text-xs text-destructive">
                          {issue}
                        </p>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove post ${index + 1}`}
                      className="self-end sm:self-start"
                      onClick={() =>
                        setItems((current) =>
                          current.filter((other) => other.id !== item.id)
                        )
                      }
                    >
                      <Bin />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <aside className="order-1 space-y-6 lg:sticky lg:top-6 lg:order-2 lg:max-h-[calc(100dvh-5rem)] lg:overflow-y-auto lg:border-l lg:pl-6 scrollbar-none">
          <section className="space-y-3">
            <Label>Post to</Label>
            <AccountPicker
              connections={publishable}
              selected={selected}
              onToggle={(id) =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (!next.delete(id)) next.add(id);
                  return next;
                })
              }
            />
          </section>

          <section className="space-y-6">
            <div className="space-y-3">
              <Label>First post</Label>
              <DateTimePicker
                aria-label="First post"
                value={start}
                onChange={setStart}
                min={new Date()}
                max={new Date(Date.now() + MAX_SCHEDULE_DAYS * 86_400_000)}
              />
            </div>
            <div className="space-y-3">
              <Label>Then every</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Segment
                  label="Time between posts"
                  value={gap}
                  options={GAPS}
                  onChange={setGap}
                />
                {gap === "custom" && (
                  <>
                    <Input
                      type="number"
                      min={1}
                      aria-label="Gap"
                      value={every}
                      onChange={(event) => setEvery(event.target.value)}
                      className="w-20"
                    />
                    <Segment
                      label="Gap unit"
                      value={unit}
                      options={UNITS}
                      onChange={setUnit}
                    />
                  </>
                )}
              </div>
            </div>
          </section>

          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {items.length} post{items.length === 1 ? "" : "s"} ×{" "}
              {targets.length} account{targets.length === 1 ? "" : "s"}
              {blocked > 0 && ` · ${blocked} need attention`}
            </p>
            <Button
              variant="primary"
              className="w-full"
              disabled={
                busy ||
                !items.length ||
                !targets.length ||
                blocked > 0 ||
                uploading
              }
              onClick={() => schedule.mutate()}
            >
              {busy
                ? "Scheduling…"
                : !items.length
                  ? "Add media or a CSV"
                  : !targets.length
                    ? "Choose an account"
                    : uploading
                      ? "Uploading media…"
                      : `Schedule ${items.length}`}
            </Button>
          </div>
        </aside>
      </fieldset>
    </PageLayout>
  );
}
