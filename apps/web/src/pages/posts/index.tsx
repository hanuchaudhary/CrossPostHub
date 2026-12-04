import { useState } from "react";

import { useQuery } from "@tanstack/react-query";

import { CreatePostButton } from "@/components/posts/composer";
import { postState, type PostView } from "@/components/posts/post-group";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PostList, QueryState } from "@/components/workspace/common";
import { earliest, groupPosts, postTime } from "@/lib/groups";
import { queries } from "@/lib/query";
import type { Post } from "@/lib/types";

import { PageLayout } from "../page-layout";

type Filter = "ALL" | "UPCOMING" | "POSTED" | "FAILED" | "DRAFTS";

const FILTERS: Record<
  Filter,
  { label: string; match: (post: Post) => boolean; empty: string }
> = {
  ALL: {
    label: "All",
    match: () => true,
    empty: "Create your first post and start a little momentum.",
  },
  UPCOMING: {
    label: "Upcoming",
    match: (post) => ["scheduled", "posting"].includes(postState(post)),
    empty: "Nothing scheduled. Give your next idea a date.",
  },
  POSTED: {
    label: "Posted",
    match: (post) => postState(post) === "posted",
    empty: "Nothing posted yet.",
  },
  FAILED: {
    label: "Failed",
    match: (post) => postState(post) === "failed",
    empty: "No failed posts. Nice.",
  },
  DRAFTS: {
    label: "Drafts",
    match: (post) => postState(post) === "draft",
    empty: "No drafts saved.",
  },
};

const VIEW_KEY = "posts-view";

export default function PostsPage() {
  const posts = useQuery(queries.posts());
  const [filter, setFilter] = useState<Filter>("ALL");
  const [view, setView] = useState<PostView>(() =>
    localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "list"
  );
  const all = groupPosts(posts.data ?? []);
  const matching = (key: Filter) =>
    all.filter((group) => group.some(FILTERS[key].match));
  const shown = matching(filter).sort((a, b) =>
    filter === "UPCOMING"
      ? earliest(a.filter(FILTERS.UPCOMING.match)) -
        earliest(b.filter(FILTERS.UPCOMING.match))
      : Math.max(...b.map(postTime)) - Math.max(...a.map(postTime))
  );

  return (
    <PageLayout
      title="A little body of work."
      description="Everything you’ve published, planned, and put into motion."
      actions={<CreatePostButton />}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FilterTabs
            label="Filter posts"
            value={filter}
            onChange={setFilter}
            options={(Object.keys(FILTERS) as Filter[]).map((key) => ({
              key,
              label: FILTERS[key].label,
              count: posts.isSuccess ? matching(key).length : undefined,
            }))}
          />
          <FilterTabs
            label="Layout"
            value={view}
            onChange={(value) => {
              localStorage.setItem(VIEW_KEY, value);
              setView(value);
            }}
            options={[
              { key: "list", label: "List" },
              { key: "cards", label: "Cards" },
            ]}
          />
        </div>
        <QueryState
          loadingLabel="Loading your posts"
          pending={posts.isPending}
          error={posts.error}
          retry={() => posts.refetch()}
        />
        {posts.isSuccess && (
          <PostList groups={shown} view={view} empty={FILTERS[filter].empty} />
        )}
      </div>
    </PageLayout>
  );
}
