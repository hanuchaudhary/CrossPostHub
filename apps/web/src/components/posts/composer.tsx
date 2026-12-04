import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";

import { ArrowRight, Plus } from "@keyline-icons/react/duotone";
import {
  useIsMutating,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { motion } from "motion/react";

import { PLATFORM_RULES, PLATFORMS } from "@repo/shared/platforms";
import { exceedsPostLimits, getPlan } from "@repo/shared/pricing";

import { useConfirm } from "@/components/confirm-dialog";
import { ProviderStack } from "@/components/post/provider-stack";
import {
  AccountPicker,
  Counter,
  Field,
  formatWhen,
  FULL_PAGE_DIALOG,
  hashtags,
  localInput,
  MAX_SCHEDULE_DAYS,
  nextHour,
  Section,
  Segment,
} from "@/components/post/shared";
import { useConnections } from "@/components/post/use-social";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  adaptCaptions,
  api,
  createPost,
  deleteMedia,
  deletePost,
  errorMessage,
  mediaUrl,
  uploadMedia,
} from "@/lib/api";
import type { SocialConnection, SocialProvider } from "@/lib/api/post";
import { authClient } from "@/lib/auth-client";
import {
  type Content,
  contentFor as resolveContent,
  type Overrides,
  useComposerStore,
} from "@/lib/composer-store";
import { getChannel } from "@/lib/constants";
import { draftContent, draftSelection } from "@/lib/groups";
import { mutationKeys, queries, queryClient, refreshPosts } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { Platform, Post, PostInput } from "@/lib/types";
import { cn } from "@/lib/utils";

import {
  MediaUpload,
  useMediaUploads,
  validatePlatformMedia,
} from "./media-upload";
import { PostPreview } from "./preview";

type ComposerRequest = { date?: Date; drafts?: Post[] };
const ComposerContext = createContext<
  (date?: Date, drafts?: Post[]) => void
>(() => {});
export const useComposer = () => useContext(ComposerContext);
export function CreatePostButton() {
  const open = useComposer();
  return (
    <Button variant="primary" onClick={() => open()}>
      <Plus />
      Create a post
    </Button>
  );
}
export function ComposerProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ComposerRequest | null>(null);
  const busy = useIsMutating({ mutationKey: mutationKeys.createPost }) > 0;
  const openComposer = useCallback((date?: Date, drafts?: Post[]) => {
    useComposerStore.getState().reset({
      whenMode: date ? "schedule" : "now",
      when: localInput(date ?? nextHour()),
    });
    setRequest({ date, drafts });
  }, []);
  return (
    <ComposerContext.Provider value={openComposer}>
      {children}
      <Dialog
        disablePointerDismissal
        open={!!request}
        onOpenChange={(open, details) => {
          if (busy) {
            details.cancel();
            return;
          }
          if (!open) setRequest(null);
        }}
      >
        {request &&
          (request.drafts ? (
            <DraftComposer
              drafts={request.drafts}
              close={() => setRequest(null)}
            />
          ) : (
            <PostComposer close={() => setRequest(null)} />
          ))}
      </Dialog>
    </ComposerContext.Provider>
  );
}
type LoadedDraft = {
  posts: Post[];
  shared: Content;
  variants: Overrides;
  customized: boolean;
  media: Map<File, string>;
};

async function loadDraft(posts: Post[]): Promise<LoadedDraft> {
  const keys = [...new Set(posts.flatMap((post) => post.mediaKeys))];
  const files = new Map(
    await Promise.all(
      keys.map(async (key) => {
        const { data } = await api.get<Blob>(mediaUrl(key), {
          responseType: "blob",
        });
        const name = key.split("/").pop()!;
        return [key, new File([data], name, { type: data.type })] as const;
      })
    )
  );
  const toContent = (post: Post): Content => ({
    text: post.text ?? "",
    files: post.mediaKeys.map((key) => files.get(key)!),
  });
  const { shared, variants, customized } = draftContent(posts);
  const base = toContent(shared);
  const changes = (post: Post): Partial<Content> => ({
    ...((post.text ?? "") !== base.text && { text: post.text ?? "" }),
    ...(JSON.stringify(post.mediaKeys) !== JSON.stringify(shared.mediaKeys) && {
      files: toContent(post).files,
    }),
  });
  return {
    posts,
    shared: base,
    variants: Object.fromEntries(
      Object.entries(variants).map(([id, post]) => [id, changes(post)])
    ),
    customized,
    media: new Map([...files].map(([key, file]) => [file, key])),
  };
}

function DraftComposer({
  drafts,
  close,
}: {
  drafts: Post[];
  close: () => void;
}) {
  const draft = useQuery({
    queryKey: ["draft", ...drafts.map((post) => post.id)],
    queryFn: () => loadDraft(drafts),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const [ready, setReady] = useState<LoadedDraft>();
  useLayoutEffect(() => {
    if (!draft.data) return;
    const { shared, variants, customized } = draft.data;
    useComposerStore.setState({ shared, variants, customized });
    setReady(draft.data);
  }, [draft.data]);
  if (ready) return <PostComposer draft={ready} close={close} />;
  return (
    <DialogContent className="gap-4 rounded-2xl p-5 sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="text-base font-medium">
          {draft.isError ? "Couldn’t open this draft" : "Opening draft…"}
        </DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          {draft.isError
            ? "Its media didn’t load. The draft is unchanged."
            : "Loading your media."}
        </DialogDescription>
      </DialogHeader>
      {draft.isError && (
        <Button variant="secondary" onClick={() => void draft.refetch()}>
          Try again
        </Button>
      )}
    </DialogContent>
  );
}

const LIMITS = Object.fromEntries(
  PLATFORMS.map((id) => [id, PLATFORM_RULES[id].text])
) as Record<Platform, number>;

const NOTES = Object.fromEntries(
  PLATFORMS.map((id) => [id, PLATFORM_RULES[id].note])
) as Record<Platform, string>;

const platformOf = (provider: SocialProvider): Platform | null => {
  if (provider === "x") return "twitter";
  return (PLATFORMS as readonly string[]).includes(provider)
    ? (provider as Platform)
    : null;
};

const providerOf = (platform: Platform): SocialProvider =>
  platform === "twitter" ? "x" : platform;

const WHEN = [
  { id: "now", label: "Now" },
  { id: "schedule", label: "Schedule" },
  { id: "queue", label: "Queue" },
] as const;

const MODE = [
  { id: false, label: "Same for all" },
  { id: true, label: "Per platform" },
] as const;

type CreatedPosts = { results: { provider: Platform; jobId: string }[] };

async function waitForPublish(ids: string[]) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 2000));
    const posts = await queryClient.fetchQuery({
      ...queries.posts(),
      staleTime: 0,
    });
    const mine = posts.filter((post) => ids.includes(post.id));
    const failed = mine.find((post) => post.status === "FAILED");
    if (failed)
      throw new Error(
        `Couldn’t post to ${getChannel(failed.provider)?.name ?? failed.provider}.`
      );
    if (
      mine.length === ids.length &&
      mine.every((p) => p.status === "SUCCESS")
    ) {
      void refreshPosts();
      return;
    }
  }
  throw new Error("Still posting. Check All posts in a minute.");
}

type Uploads = ReturnType<typeof useMediaUploads>;

/** The create-post request, its checks, and the toast that follows it. */
function usePublish({
  providers,
  targets,
  shared,
  contentFor,
  uploads,
  scheduling,
  queued,
  scheduleValid,
  when,
  replaces,
  close,
}: {
  providers: Platform[];
  targets: { id: string; name: string }[];
  shared: Content;
  contentFor: (id: Platform) => Content;
  uploads: Uploads;
  scheduling: boolean;
  queued: boolean;
  scheduleValid: boolean;
  when: string;
  replaces: string[];
  close: () => void;
}) {
  const mutation = useMutation({
    mutationKey: mutationKeys.createPost,
    mutationFn: async (draft: boolean) => {
      if (!providers.length) throw new Error("Choose an account to post to.");
      const create = () => {
        const filesToPublish = [
          ...new Set(providers.flatMap((id) => contentFor(id).files)),
        ];
        const platformContent: PostInput["platformContent"] = {};
        for (const id of providers) {
          const content = contentFor(id);
          platformContent[id] = {
            text: content.text.trim(),
            mediaKeys: uploads.keys(content.files),
          };
        }
        uploads.retain(filesToPublish);
        return createPost({
          text: shared.text.trim(),
          mediaKeys: [],
          providers,
          connectionIds: targets.map((target) => target.id),
          platformContent,
          draft,
          useQueue: queued && !draft,
          scheduleAt:
            scheduling && !draft ? new Date(when).toISOString() : undefined,
        });
      };
      const send = async () => {
        const created = await create();
        const removed = await Promise.allSettled(replaces.map(deletePost));
        if (removed.some((result) => result.status === "rejected"))
          toast.warning("The old draft couldn’t be removed. Delete it in All posts.");
        return created;
      };
      if (draft) {
        for (const id of providers) {
          const content = contentFor(id);
          if (!content.text.trim() && !content.files.length)
            throw new Error(`Add text or media for ${getChannel(id)?.name}.`);
        }
        return send();
      }
      if (scheduling && !scheduleValid)
        throw new Error("Choose a date and time in the future.");
      for (const id of providers) {
        const content = contentFor(id);
        if (!content.text.trim() && !content.files.length)
          throw new Error(`Add text or media for ${getChannel(id)?.name}.`);
        if (content.text.length > LIMITS[id])
          throw new Error(`Your ${getChannel(id)?.name} caption is too long.`);
        const mediaError = validatePlatformMedia(id, content.files);
        if (mediaError) throw new Error(mediaError);
      }
      const [posts, subscription] = await Promise.all([
        queryClient.fetchQuery({ ...queries.posts(), staleTime: 0 }),
        queryClient.fetchQuery({ ...queries.subscription(), staleTime: 0 }),
      ]);
      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const monthly = posts.filter(
        (p) => p.status !== "DRAFT" && new Date(p.createdAt) >= monthStart
      );
      if (
        exceedsPostLimits(
          getPlan(subscription.subscription?.planId),
          monthly.length + targets.length,
          scheduling || queued
            ? monthly.filter((p) => p.isScheduled).length + targets.length
            : 0
        )
      )
        throw new Error(
          "Monthly post limit reached. Compare plans in Billing."
        );
      return send();
    },
    onSuccess: () => {
      void refreshPosts();
      close();
    },
  });

  function publish() {
    const where =
      targets.length === 1 ? targets[0]!.name : `${targets.length} accounts`;
    const later = scheduling || queued;
    const at = formatWhen(new Date(when).toISOString());
    toast
      .promise(
        mutation
          .mutateAsync(false)
          .then((created: CreatedPosts) =>
            later
              ? undefined
              : waitForPublish(created.results.map((item) => item.jobId))
          ),
        {
          loading: later ? "Scheduling…" : `Posting to ${where}…`,
          success: queued
            ? `Added to the queue for ${where}`
            : later
              ? `Scheduled for ${at} on ${where}`
              : `Posted to ${where}`,
          error: (error) => errorMessage(error),
        }
      )
      .catch(() => undefined);
  }

  function saveDraft() {
    toast
      .promise(mutation.mutateAsync(true), {
        loading: "Saving draft…",
        success: "Draft saved",
        error: (error) => errorMessage(error),
      })
      .catch(() => undefined);
  }

  return { mutation, publish, saveDraft };
}

/** Caption and media for everyone, or for one platform. */
function CaptionEditor({
  platform,
  content,
  providers,
  uploads,
  disabled,
  onFocus,
  onChange,
}: {
  platform?: Platform;
  content: Content;
  providers: Platform[];
  uploads: Uploads;
  disabled: boolean;
  onFocus: () => void;
  onChange: (patch: Partial<Content>) => void;
}) {
  const limits = platform ? [platform] : providers;
  const limit = Math.min(...limits.map((id) => LIMITS[id]), 3000);
  const id = `post-caption-${platform ?? "shared"}`;
  const fields = (
    <>
      <Field
        id={id}
        label="Caption"
        provider={platform ? providerOf(platform) : undefined}
        counter={
          <>
            {limits.includes("instagram") && (
              <Counter value={hashtags(content.text)} max={30} unit="tags" />
            )}
            <Counter value={content.text.length} max={limit} />
          </>
        }
      >
        <Textarea
          id={id}
          value={content.text}
          placeholder={
            platform
              ? `Write your ${getChannel(platform)?.name} caption…`
              : "What would you like to share?"
          }
          aria-invalid={content.text.length > limit}
          onFocus={onFocus}
          onChange={(event) => onChange({ text: event.target.value })}
          className="min-h-40 max-h-72 focus-visible:outline-0 focus-visible:ring-0"
        />
      </Field>
      <MediaUpload
        files={content.files}
        platforms={limits}
        uploads={uploads}
        disabled={disabled}
        onChange={(files) => onChange({ files })}
      />
    </>
  );
  return platform ? (
    <Section
      provider={providerOf(platform)}
      note={NOTES[platform]}
    >
      {fields}
    </Section>
  ) : (
    <Section
      title="Your post"
      icon={
        <ProviderStack
          size="lg"
          providers={providers.map(providerOf)}
          className="-space-x-1"
        />
      }
      note="One caption and media for every account you picked."
    >
      {fields}
    </Section>
  );
}

function PreviewPanel({
  providers,
  platform,
  content,
  author,
  onPlatformChange,
}: {
  providers: Platform[];
  platform: Platform;
  content: Content;
  author: ComponentProps<typeof PostPreview>["author"];
  onPlatformChange: (platform: Platform) => void;
}) {
  return (
    <div className="space-y-3 border-t p-5 sm:p-6 lg:min-h-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm txt text-muted-foreground">Preview</p>
        {providers.length > 1 && (
          <Segment
            label="Preview platform"
            value={platform}
            options={providers.map((id) => ({
              id,
              name: getChannel(id)?.name ?? id,
              label: (
                <img
                  src={getChannel(id)?.icon}
                  alt=""
                  className={cn("size-4", getChannel(id)?.iconClassName)}
                />
              ),
            }))}
            onChange={onPlatformChange}
          />
        )}
      </div>
      <PostPreview
        key={platform}
        platform={platform}
        text={content.text}
        files={content.files}
        author={author}
      />
      <p className="text-xs text-muted-foreground">
        Preview only. Cropping and layout can vary by device and platform.
      </p>
    </div>
  );
}

const NO_CONNECTIONS: SocialConnection[] = [];

function PostComposer({
  draft,
  close,
}: {
  draft?: LoadedDraft;
  close: () => void;
}) {
  const { data: connections = NO_CONNECTIONS, isPending: connectionsPending } =
    useConnections();
  const { data: session } = authClient.useSession();
  const {
    selected,
    picked,
    shared,
    variants,
    customized,
    preview,
    whenMode,
    when,
    select,
    toggle,
    edit,
    setCustomized,
    setPreview,
    setWhenMode,
    setWhen,
  } = useComposerStore();
  const scheduling = whenMode === "schedule";
  const queued = whenMode === "queue";
  const slots = useQuery(queries.slots());
  const noSlots = queued && slots.data?.length === 0;

  useEffect(() => {
    if (picked) return;
    select(
      draft
        ? draftSelection(draft.posts, connections).selected
        : new Set(
            connections
              .filter(
                (item) => item.status === "ACTIVE" && platformOf(item.provider)
              )
              .map((item) => item.id)
          )
    );
  }, [connections, picked, draft, select]);

  const missing =
    draft && !connectionsPending
      ? draftSelection(draft.posts, connections).missing
      : [];

  const publishable = connections.filter((item) => platformOf(item.provider));
  const targets = publishable.filter((item) => selected.has(item.id));
  const providers = [
    ...new Set(targets.map((item) => platformOf(item.provider)!)),
  ];
  const contentFor = (id: Platform) =>
    resolveContent({ shared, variants, customized }, id);
  const previewPlatform = providers.includes(preview)
    ? preview
    : (providers[0] ?? preview);
  const previewContent = contentFor(previewPlatform);

  const mediaIssues = providers.flatMap((id) => {
    const error = validatePlatformMedia(id, contentFor(id).files);
    return error ? [`${getChannel(id)?.name}: ${error}`] : [];
  });
  const uploads = useMediaUploads(uploadMedia, deleteMedia, draft?.media);
  useEffect(() => {
    const used = new Set([
      ...shared.files,
      ...Object.values(variants).flatMap((content) => content.files ?? []),
    ]);
    for (const file of uploads.entries.keys()) {
      if (!used.has(file)) uploads.release(file);
    }
  }, [shared, variants, uploads]);
  const publishingFiles = [
    ...new Set(providers.flatMap((id) => contentFor(id).files)),
  ];
  const uploading = publishingFiles.some(
    (file) => uploads.entries.get(file)?.status === "uploading"
  );
  const uploadsBlocked = publishingFiles.some(
    (file) => uploads.entries.get(file)?.status !== "uploaded"
  );
  const tooLong = providers.some(
    (id) => contentFor(id).text.length > LIMITS[id]
  );
  const empty = providers.some(
    (id) => !contentFor(id).text.trim() && !contentFor(id).files.length
  );

  const scheduledMs = new Date(when).getTime() - Date.now();
  const scheduleValid =
    Number.isFinite(scheduledMs) &&
    scheduledMs > 0 &&
    scheduledMs <= MAX_SCHEDULE_DAYS * 86_400_000;

  const confirm = useConfirm();
  const navigate = useNavigate();
  const subscription = useQuery(queries.subscription());
  const [adapting, setAdapting] = useState(false);

  async function adapt() {
    if (!getPlan(subscription.data?.subscription?.planId).limits.aiCaptions) {
      void confirm({
        title: "AI captions are on Pro and Premium",
        description: "Upgrade to adapt one caption for each platform.",
        confirmLabel: "See plans",
        onConfirm: () => {
          close();
          void navigate("/billing");
        },
      });
      return;
    }
    const typed =
      customized &&
      providers.some((id) => {
        const text = variants[id]?.text ?? "";
        return text.trim() && text !== shared.text;
      });
    if (
      typed &&
      !(await confirm({
        title: "Replace your captions?",
        description: "This rewrites the per-platform captions you typed.",
        confirmLabel: "Replace",
      }))
    )
      return;
    setAdapting(true);
    try {
      const { captions, dropped } = await adaptCaptions(
        shared.text.trim(),
        providers
      );
      for (const id of providers) {
        const text = captions[id];
        if (text !== undefined) edit({ text }, id);
      }
      setCustomized(true);
      if (dropped.length)
        toast.warning(
          `No suggestion for ${dropped.map((id) => getChannel(id)?.name ?? id).join(", ")}: it came back too long.`
        );
      else toast.success("Captions ready. Review them before posting.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setAdapting(false);
    }
  }

  const { mutation, publish, saveDraft } = usePublish({
    providers,
    targets,
    shared,
    contentFor,
    uploads,
    scheduling,
    queued,
    scheduleValid,
    when,
    replaces:
      draft?.posts
        .filter((post) => !missing.includes(post))
        .map((post) => post.id) ?? [],
    close,
  });

  function editor(platform?: Platform) {
    return (
      <CaptionEditor
        key={platform ?? "shared"}
        platform={platform}
        content={platform ? contentFor(platform) : shared}
        providers={providers}
        uploads={uploads}
        disabled={mutation.isPending}
        onFocus={() => platform && setPreview(platform)}
        onChange={(patch) => edit(patch, platform)}
      />
    );
  }

  const label = mutation.isPending
    ? scheduling || queued
      ? "Scheduling…"
      : "Posting…"
    : uploading
      ? "Uploading media…"
      : targets.length === 0
        ? "Choose an account"
        : scheduling
          ? "Schedule"
          : queued
            ? "Add to queue"
            : targets.length > 1
            ? `Post to ${targets.length} accounts`
            : `Post to ${targets[0]!.name}`;

  return (
    <DialogContent
      showCloseButton={!mutation.isPending}
      className={cn(
        FULL_PAGE_DIALOG,
        "flex flex-col gap-0 overflow-hidden p-0 rounded-4xl"
      )}
    >
      <DialogHeader className="border-b p-5 sm:p-6">
        <DialogTitle className="heading flex items-center gap-2 text-xl!">
          {draft ? "Edit draft" : "Create post"}
        </DialogTitle>
        <DialogDescription className="subheading text-base!">
          Post straight to Instagram, LinkedIn and X.
        </DialogDescription>
      </DialogHeader>

      <fieldset
        disabled={mutation.isPending}
        className="grid min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-none lg:grid-cols-[minmax(0,1fr)_24rem] lg:overflow-hidden"
      >
        <div className="order-2 space-y-4 p-5 sm:p-6 lg:order-1 lg:overflow-y-auto scrollbar-none">
          {providers.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Label>Content</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={adapting || !shared.text.trim()}
                  onClick={() => void adapt()}
                >
                  {adapting ? "Adapting…" : "Adapt for each platform"}
                </Button>
                <Segment
                  label="Content mode"
                  value={customized}
                  options={MODE}
                  onChange={setCustomized}
                />
              </div>
            </div>
          )}
          {providers.length === 0 ? (
            <p className="rounded-2xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
              Choose an account to write its post.
            </p>
          ) : customized ? (
            providers.map((id) => editor(id))
          ) : (
            editor()
          )}
          {mediaIssues.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
              {mediaIssues.map((issue) => (
                <p key={issue}>{issue}</p>
              ))}
            </div>
          )}
        </div>

        <motion.aside layoutScroll className="order-1 border-b lg:order-2 lg:overflow-y-auto scrollbar-none lg:border-b-0 lg:border-l">
          <div className="space-y-2 p-5 sm:p-6">
            <section className="space-y-3 mb-6">
              <Label>Post to</Label>
              {connectionsPending ? (
                <Skeleton className="h-8 w-full rounded-full" />
              ) : (
                <AccountPicker
                  connections={publishable}
                  selected={selected}
                  onToggle={toggle}
                  onConnect={close}
                />
              )}
              {missing.length > 0 && (
                <p className="text-sm text-amber-700 dark:text-amber-400">
                  Not connected:{" "}
                  {[
                    ...new Set(
                      missing.map(
                        (post) =>
                          getChannel(post.provider)?.name ?? post.provider
                      )
                    ),
                  ].join(", ")}
                  . That draft is kept as it is.
                </p>
              )}
              {publishable.length === 0 && !connectionsPending && (
                <Link
                  to="/connections"
                  onClick={close}
                  className="group flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                >
                  Manage social accounts
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
              )}
            </section>

            <section className="space-y-2">
              <Label>When</Label>
              <div className="w-fit space-y-2">
                <Segment
                  label="When to post"
                  value={whenMode}
                  options={WHEN}
                  onChange={setWhenMode}
                />
                {noSlots && (
                  <Link
                    to="/settings"
                    onClick={close}
                    className="group flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                  >
                    Set your posting times in Preferences
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                )}
                {scheduling && (
                  <DateTimePicker
                    aria-label="Post at"
                    value={when}
                    onChange={setWhen}
                    min={new Date()}
                    max={new Date(Date.now() + MAX_SCHEDULE_DAYS * 86_400_000)}
                  />
                )}
              </div>
            </section>

            <Button
              variant="primary"
              className="w-full"
              onClick={publish}
              disabled={
                mutation.isPending ||
                targets.length === 0 ||
                tooLong ||
                empty ||
                mediaIssues.length > 0 ||
                uploadsBlocked ||
                (scheduling && !scheduleValid) ||
                (queued && !slots.data?.length)
              }
            >
              {label}
            </Button>
            <Button
              variant="secondary"
              className="w-full"
              onClick={saveDraft}
              disabled={
                mutation.isPending ||
                targets.length === 0 ||
                empty ||
                uploadsBlocked
              }
            >
              Save draft
            </Button>
          </div>

          <PreviewPanel
            providers={providers}
            platform={previewPlatform}
            content={previewContent}
            author={{
              name: session?.user.name ?? "Your name",
              image: session?.user.image,
            }}
            onPlatformChange={setPreview}
          />
        </motion.aside>
      </fieldset>
    </DialogContent>
  );
}
