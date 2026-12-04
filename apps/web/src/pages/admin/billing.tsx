import { type ReactNode, useState } from "react";

import { useQuery } from "@tanstack/react-query";

import { getPlan } from "@repo/shared/pricing";

import { FilterSelect, SearchInput } from "@/components/admin/filters";
import { date, money } from "@/components/admin/format";
import { Pager } from "@/components/admin/pager";
import { DataTable, EmptyRows, Person } from "@/components/admin/table";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { TableCell, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/workspace/common";
import { queries } from "@/lib/query";
import type { AdminOwner, QueryStateProps } from "@/lib/types";

import { PageLayout } from "../page-layout";

const views = [
  { id: "transactions", label: "Transactions" },
  { id: "subscriptions", label: "Subscriptions" },
  { id: "webhooks", label: "Webhook log" },
] as const;
const payments = [
  { id: "", label: "All statuses" },
  { id: "SUCCESS", label: "Paid" },
  { id: "FAILED", label: "Failed" },
  { id: "PENDING", label: "Pending" },
  { id: "REFUNDED", label: "Refunded" },
  { id: "CANCELLED", label: "Cancelled" },
] as const;
const states = [
  { id: "", label: "All statuses" },
  { id: "active", label: "Active" },
  { id: "on_hold", label: "On hold" },
  { id: "pending", label: "Pending" },
  { id: "cancelled", label: "Cancelled" },
  { id: "expired", label: "Expired" },
] as const;
const sources = [
  { id: "", label: "Any source" },
  { id: "dodo", label: "Dodo" },
  { id: "given", label: "Given by admin" },
] as const;

export default function AdminBillingPage() {
  const [view, setView] = useState<(typeof views)[number]["id"]>(
    "transactions"
  );
  return (
    <PageLayout title="Payments" description="Money and plans across accounts.">
      <Segmented
        role="tablist"
        label="Billing view"
        value={view}
        options={views}
        onChange={setView}
        className="mb-4"
      />
      {view === "transactions" && <Transactions />}
      {view === "subscriptions" && <Subscriptions />}
      {view === "webhooks" && <Webhooks />}
    </PageLayout>
  );
}

function useFilters() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const filter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };
  return {
    search,
    status,
    page,
    setPage,
    setSearch: filter(setSearch),
    setStatus: filter(setStatus),
    params: {
      search: search.trim() || undefined,
      status: status || undefined,
      page,
    },
  };
}

function List({
  query,
  page,
  onPage,
  noun,
  columns,
  children,
}: {
  query: {
    isPending: boolean;
    error: QueryStateProps["error"];
    refetch: () => unknown;
    data?: { total: number; pageSize: number };
  };
  page: number;
  onPage: (page: number) => void;
  noun: string;
  columns: { label: string; end?: boolean }[];
  children: ReactNode;
}) {
  return (
    <>
      <QueryState
        loadingLabel={`Loading ${noun}s`}
        pending={query.isPending}
        error={query.error}
        retry={() => query.refetch()}
      />
      {query.data && (
        <>
          {query.data.total ? (
            <DataTable columns={columns}>{children}</DataTable>
          ) : (
            <EmptyRows>Nothing here yet.</EmptyRows>
          )}
          <Pager
            page={page}
            total={query.data.total}
            pageSize={query.data.pageSize}
            noun={noun}
            onChange={onPage}
          />
        </>
      )}
    </>
  );
}

const Owner = ({ user }: { user: AdminOwner }) => (
  <TableCell>
    <Person
      name={user.name}
      note={user.email}
      image={user.image}
      to={`/admin/users/${user.id}`}
    />
  </TableCell>
);

const Stamp = ({ children }: { children: ReactNode }) => (
  <TableCell className="text-muted-foreground tabular-nums">
    {children}
  </TableCell>
);

function Transactions() {
  const filters = useFilters();
  const query = useQuery(queries.adminTransactions(filters.params));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={filters.search} onChange={filters.setSearch} />
        <FilterSelect
          label="Payment status"
          icon="check"
          value={filters.status}
          options={payments}
          onChange={filters.setStatus}
        />
      </div>
      <List
        query={query}
        page={filters.page}
        onPage={filters.setPage}
        noun="transaction"
        columns={[
          { label: "User" },
          { label: "Amount", end: true },
          { label: "Refunded", end: true },
          { label: "Status" },
          { label: "Date" },
        ]}
      >
        {query.data?.rows.map((row) => (
          <TableRow key={row.id}>
            <Owner user={row.user} />
            <TableCell className="text-right font-medium tabular-nums">
              {money(row.amount, row.currency)}
            </TableCell>
            <TableCell className="text-right text-muted-foreground tabular-nums">
              {row.refundedAmount
                ? money(row.refundedAmount, row.currency)
                : "—"}
            </TableCell>
            <TableCell className="whitespace-normal">
              <Badge
                variant={row.status === "FAILED" ? "destructive" : "secondary"}
              >
                {row.status.toLowerCase()}
              </Badge>
              {row.failureReason && (
                <p className="mt-1 max-w-xs text-xs text-destructive">
                  {row.failureReason}
                </p>
              )}
            </TableCell>
            <Stamp>{date(row.createdAt)}</Stamp>
          </TableRow>
        ))}
      </List>
    </>
  );
}

function Subscriptions() {
  const filters = useFilters();
  const [source, setSource] = useState<(typeof sources)[number]["id"]>("");
  const query = useQuery(
    queries.adminSubscriptions({
      ...filters.params,
      source: source || undefined,
    })
  );
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={filters.search} onChange={filters.setSearch} />
        <FilterSelect
          label="Subscription status"
          icon="check"
          value={filters.status}
          options={states}
          onChange={filters.setStatus}
        />
        <FilterSelect
          label="Source"
          icon="billing"
          value={source}
          options={sources}
          onChange={(value) => {
            setSource(value);
            filters.setPage(1);
          }}
        />
      </div>
      <List
        query={query}
        page={filters.page}
        onPage={filters.setPage}
        noun="subscription"
        columns={[
          { label: "User" },
          { label: "Plan" },
          { label: "Source" },
          { label: "Status" },
          { label: "Next billing" },
          { label: "Started" },
        ]}
      >
        {query.data?.rows.map((row) => (
          <TableRow key={row.id}>
            <Owner user={row.user} />
            <TableCell className="font-medium">
              {getPlan(row.planId).title}
            </TableCell>
            <TableCell>
              <Badge variant="outline">{row.given ? "Given" : "Dodo"}</Badge>
            </TableCell>
            <TableCell>
              <Badge variant="secondary">
                {row.status.replaceAll("_", " ")}
              </Badge>
            </TableCell>
            <Stamp>{row.nextBillingAt ? date(row.nextBillingAt) : "—"}</Stamp>
            <Stamp>{date(row.createdAt)}</Stamp>
          </TableRow>
        ))}
      </List>
    </>
  );
}

function Webhooks() {
  const [page, setPage] = useState(1);
  const query = useQuery(queries.adminWebhooks(page));
  return (
    <List
      query={query}
      page={page}
      onPage={setPage}
      noun="event"
      columns={[{ label: "Event" }, { label: "Received" }]}
    >
      {query.data?.rows.map((row) => (
        <TableRow key={row.id}>
          <TableCell className="font-medium">{row.type}</TableCell>
          <Stamp>{new Date(row.createdAt).toLocaleString()}</Stamp>
        </TableRow>
      ))}
    </List>
  );
}
