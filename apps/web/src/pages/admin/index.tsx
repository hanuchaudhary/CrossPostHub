import { useState } from "react";

import { useQuery } from "@tanstack/react-query";

import { getPlan } from "@repo/shared/pricing";

import { BarChart } from "@/components/admin/bar-chart";
import { money } from "@/components/admin/format";
import { Platform } from "@/components/admin/table";
import { Icon, type IconName } from "@/components/ui/icon";
import { Segmented } from "@/components/ui/segmented";
import { QueryState } from "@/components/workspace/common";
import { Panel } from "@/components/workspace/panel";
import { queries } from "@/lib/query";
import type { AdminOverview, AdminRange, AdminStats } from "@/lib/types";

import { PageLayout } from "../page-layout";

const stats: {
  key: keyof AdminOverview;
  name: string;
  icon: IconName;
  note: string;
}[] = [
  { key: "users", name: "Users", icon: "user", note: "Everyone signed up" },
  {
    key: "newUsers",
    name: "New users",
    icon: "plus",
    note: "Joined in the last 30 days",
  },
  { key: "posts", name: "Posts", icon: "send", note: "Drafts not counted" },
  {
    key: "scheduled",
    name: "Scheduled",
    icon: "calendar",
    note: "Waiting to go out",
  },
  { key: "failed", name: "Failed", icon: "close", note: "Did not publish" },
];

const ranges = [
  { id: "day", label: "Daily" },
  { id: "week", label: "Weekly" },
  { id: "month", label: "Monthly" },
] as const;

export default function AdminOverviewPage() {
  const overview = useQuery(queries.adminOverview());
  const [range, setRange] = useState<AdminRange>("day");
  const growth = useQuery(queries.adminStats(range));

  return (
    <PageLayout
      title="Admin"
      description="How CrossPostHub is doing across all accounts."
    >
      <div className="space-y-6 pb-6">
        <QueryState
          loadingLabel="Loading admin overview"
          pending={overview.isPending}
          error={overview.error}
          retry={() => overview.refetch()}
        />
        {overview.isSuccess && (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
            {stats.map((stat) => (
              <div key={stat.key} className="rounded-2xl bg-secondary/50 p-1">
                <div className="rounded-xl bg-white p-4 ring-1 ring-secondary dark:bg-background/60">
                  <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Icon name={stat.icon} size={16} />
                    {stat.name}
                  </dt>
                  <dd className="mt-3 text-3xl font-light tabular-nums">
                    {overview.data[stat.key]}
                  </dd>
                </div>
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  {stat.note}
                </p>
              </div>
            ))}
          </dl>
        )}
        <QueryState
          loadingLabel="Loading growth and revenue"
          pending={growth.isPending}
          error={growth.error}
          retry={() => growth.refetch()}
        />
        {growth.isSuccess && (
          <>
            <Revenue revenue={growth.data.revenue} />
            <Segmented
              label="Group growth by"
              value={range}
              options={ranges}
              onChange={setRange}
            />
            <div className="grid items-start gap-6 xl:grid-cols-2">
              <Panel
                id="signups-heading"
                title="Signups"
                description="New accounts, in UTC."
              >
                <BarChart
                  points={growth.data.signups}
                  range={range}
                  noun="signups"
                />
              </Panel>
              <Panel
                id="volume-heading"
                title="Posts"
                description="Posts created, drafts not counted."
              >
                <BarChart
                  points={growth.data.posts}
                  range={range}
                  noun="posts"
                />
              </Panel>
            </div>
            <Platforms platforms={growth.data.platforms} />
          </>
        )}
      </div>
    </PageLayout>
  );
}

function Revenue({ revenue }: { revenue: AdminStats["revenue"] }) {
  const sum = (key: "amount" | "refunded") =>
    revenue.collected.length
      ? revenue.collected
          .map((row) => money(row[key], row.currency))
          .join(" + ")
      : money(0, "USD");
  const tiles = [
    { name: "MRR", value: money(revenue.mrr * 100, "USD") },
    {
      name: `Paying ${getPlan("pro").title}`,
      value: revenue.paid.pro,
    },
    {
      name: `Paying ${getPlan("premium").title}`,
      value: revenue.paid.premium,
    },
    { name: "Collected", value: sum("amount") },
    { name: "Refunded", value: sum("refunded") },
  ];
  return (
    <Panel
      id="revenue-heading"
      title="Revenue"
      description="From Dodo only. Plans you gave are not counted."
    >
      <dl className="grid grid-cols-2 gap-4 p-2 sm:grid-cols-3 xl:grid-cols-5">
        {tiles.map((tile) => (
          <div key={tile.name}>
            <dt className="text-xs text-muted-foreground">{tile.name}</dt>
            <dd className="mt-1 text-2xl font-light tabular-nums">
              {tile.value}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function Platforms({ platforms }: { platforms: AdminStats["platforms"] }) {
  return (
    <Panel
      id="platform-stats-heading"
      title="Posts by platform"
      description="Success rate counts finished posts only."
    >
      {platforms.length ? (
        <div className="overflow-x-auto p-2">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 text-left font-normal">Platform</th>
                <th className="py-1 text-right font-normal">Published</th>
                <th className="py-1 text-right font-normal">Failed</th>
                <th className="py-1 text-right font-normal">Waiting</th>
                <th className="py-1 pl-4 text-left font-normal">Success</th>
              </tr>
            </thead>
            <tbody>
              {platforms.map((row) => {
                const finished = row.success + row.failed;
                const rate = finished
                  ? Math.round((row.success / finished) * 100)
                  : null;
                return (
                  <tr key={row.provider} className="border-t">
                    <th scope="row" className="py-2 text-left font-normal">
                      <Platform provider={row.provider} label />
                    </th>
                    <td className="py-2 text-right">{row.success}</td>
                    <td className="py-2 text-right">{row.failed}</td>
                    <td className="py-2 text-right">{row.pending}</td>
                    <td className="w-1/3 py-2 pl-4">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                          <span
                            className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                            style={{ width: `${rate ?? 0}%` }}
                          />
                        </span>
                        <span className="w-10 text-right">
                          {rate === null ? "—" : `${rate}%`}
                        </span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-2 py-6 text-center text-sm text-muted-foreground">
          No posts yet.
        </p>
      )}
    </Panel>
  );
}
