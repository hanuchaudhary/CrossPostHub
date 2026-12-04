import { useState } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";

import { PLATFORMS } from "@repo/shared/platforms";

import { FilterSelect, SearchInput } from "@/components/admin/filters";
import { Pager } from "@/components/admin/pager";
import { platformName } from "@/components/admin/platform-name";
import {
  DataTable,
  EmptyRows,
  Person,
  Platform,
  RowMenu,
} from "@/components/admin/table";
import { useConfirm } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { TableCell, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/workspace/common";
import {
  cancelAnyPost,
  errorMessage,
  removeAnyPost,
  retryAnyPost,
} from "@/lib/api";
import { queries, queryClient, queryKeys } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { AdminPostList, AdminPostStatus } from "@/lib/types";

import { PageLayout } from "../page-layout";

const statuses: readonly { id: AdminPostStatus | ""; label: string }[] = [
  { id: "", label: "All statuses" },
  { id: "scheduled", label: "Scheduled" },
  { id: "pending", label: "Pending" },
  { id: "success", label: "Published" },
  { id: "failed", label: "Failed" },
  { id: "draft", label: "Drafts" },
  { id: "stuck", label: "Stuck" },
];
const platforms = [
  { id: "", label: "All platforms" },
  ...PLATFORMS.map((id) => ({ id, label: platformName(id), icon: id })),
];

const when = (value: string) =>
  new Date(value).toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export default function AdminPostsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<AdminPostStatus | "">("");
  const [platform, setPlatform] = useState("");
  const [page, setPage] = useState(1);
  const posts = useQuery(
    queries.adminPosts({
      search: search.trim() || undefined,
      status: status || undefined,
      platform: platform || undefined,
      page,
    })
  );
  const filter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };
  const stuck = posts.data?.stuck ?? 0;

  return (
    <PageLayout title="All user posts" description="Every post across accounts.">
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            label="Search by owner name or email"
            value={search}
            onChange={filter(setSearch)}
          />
          <FilterSelect
            label="Status"
            icon="clock"
            value={status}
            options={statuses}
            onChange={filter(setStatus)}
          />
          <FilterSelect
            label="Platform"
            icon="share"
            value={platform}
            options={platforms}
            onChange={filter(setPlatform)}
          />
        </div>
        {stuck > 0 && (
          <p role="status" className="text-sm text-destructive">
            {stuck} {stuck === 1 ? "post is" : "posts are"} more than 10 minutes
            overdue.{" "}
            <Button variant="link" onClick={() => filter(setStatus)("stuck")}>
              Show
            </Button>
          </p>
        )}
      </div>
      <QueryState
        loadingLabel="Loading posts"
        pending={posts.isPending}
        error={posts.error}
        retry={() => posts.refetch()}
      />
      {posts.isSuccess && (
        <>
          {posts.data.posts.length ? (
            <DataTable
              columns={[
                { label: "User" },
                { label: "Platform" },
                { label: "Caption" },
                { label: "Media", end: true },
                { label: "Status" },
                { label: "When" },
                { label: "Actions", hidden: true },
              ]}
            >
              {posts.data.posts.map((post) => (
                <PostRow key={post.id} post={post} />
              ))}
            </DataTable>
          ) : (
            <EmptyRows>No posts match these filters.</EmptyRows>
          )}
          <Pager
            page={page}
            total={posts.data.total}
            pageSize={posts.data.pageSize}
            noun="post"
            onChange={setPage}
          />
        </>
      )}
    </PageLayout>
  );
}

function PostRow({ post }: { post: AdminPostList["posts"][number] }) {
  const confirm = useConfirm();
  const change = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string }) =>
      run(),
    onSuccess: async (_, { done }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.adminPosts }),
        queryClient.invalidateQueries({ queryKey: queryKeys.adminOverview }),
        queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers }),
      ]);
      toast.success(done);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const ask = (
    title: string,
    description: string,
    confirmLabel: string,
    run: () => Promise<unknown>,
    done: string,
    destructive = false
  ) =>
    void confirm({
      title,
      description,
      confirmLabel,
      destructive,
      onConfirm: () => change.mutate({ run, done }),
    });
  const { upcoming } = post;

  return (
    <TableRow>
      <TableCell>
        <Person
          name={post.user.name}
          note={post.user.email}
          image={post.user.image}
          to={`/admin/users/${post.user.id}`}
        />
      </TableCell>
      <TableCell>
        <Platform provider={post.provider} />
      </TableCell>
      <TableCell className="whitespace-normal">
        <p dir="auto" className="line-clamp-2 max-w-sm min-w-48">
          {post.text || "No caption"}
        </p>
        {post.error && (
          <p className="max-w-sm text-xs text-destructive">{post.error}</p>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {post.mediaCount}
      </TableCell>
      <TableCell>
        <Badge
          variant={
            post.status === "FAILED" || post.stuck ? "destructive" : "secondary"
          }
        >
          {post.stuck
            ? "Stuck"
            : upcoming
              ? "Scheduled"
              : post.status.toLowerCase()}
        </Badge>
      </TableCell>
      <TableCell className="text-muted-foreground tabular-nums">
        {when(post.scheduledFor ?? post.createdAt)}
      </TableCell>
      <TableCell className="text-right">
        <RowMenu label="Post actions" disabled={change.isPending}>
          {(post.status === "FAILED" || post.stuck) && (
            <DropdownMenuItem
              onClick={() =>
                ask(
                  "Retry this post?",
                  "If it is already on the platform, retrying publishes it twice.",
                  "Retry",
                  () => retryAnyPost(post.id),
                  "Posting again"
                )
              }
            >
              Retry
            </DropdownMenuItem>
          )}
          {upcoming && (
            <DropdownMenuItem
              onClick={() =>
                ask(
                  "Cancel this post?",
                  "It leaves the user’s schedule and is not published.",
                  "Cancel post",
                  () => cancelAnyPost(post.id),
                  "Post cancelled",
                  true
                )
              }
            >
              Cancel
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onClick={() =>
              ask(
                "Remove this post?",
                "It is deleted here with any media no other post uses. A published copy stays on the platform.",
                "Remove",
                () => removeAnyPost(post.id),
                "Post removed",
                true
              )
            }
          >
            Remove
          </DropdownMenuItem>
        </RowMenu>
      </TableCell>
    </TableRow>
  );
}
