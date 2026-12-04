import { useState } from "react";
import { Link } from "react-router";

import { useQuery } from "@tanstack/react-query";

import { getPlan } from "@repo/shared/pricing";

import { FilterSelect, SearchInput } from "@/components/admin/filters";
import { date } from "@/components/admin/format";
import { Pager } from "@/components/admin/pager";
import {
  DataTable,
  EmptyRows,
  Person,
  Platform,
  RowMenu,
} from "@/components/admin/table";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { TableCell, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/workspace/common";
import { queries } from "@/lib/query";
import type { AdminUserFilters } from "@/lib/types";

import { PageLayout } from "../page-layout";

const plans = [
  { id: "", label: "All plans" },
  { id: "free", label: "Free" },
  { id: "pro", label: "Pro" },
  { id: "premium", label: "Premium" },
] as const;
const roles = [
  { id: "", label: "All roles" },
  { id: "USER", label: "Users" },
  { id: "ADMIN", label: "Admins" },
] as const;
const periods = [
  { id: "", label: "Any time" },
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
] as const;

export default function AdminUsersPage() {
  const [search, setSearch] = useState("");
  const [plan, setPlan] = useState<(typeof plans)[number]["id"]>("");
  const [role, setRole] = useState<(typeof roles)[number]["id"]>("");
  const [joined, setJoined] = useState<(typeof periods)[number]["id"]>("");
  const [page, setPage] = useState(1);
  const filters: AdminUserFilters = {
    search: search.trim() || undefined,
    plan: plan || undefined,
    role: role || undefined,
    joined: joined ? Number(joined) : undefined,
    page,
  };
  const users = useQuery(queries.adminUsers(filters));
  const filter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  return (
    <PageLayout title="Users" description="Everyone with an account.">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={filter(setSearch)} />
        <FilterSelect
          label="Role"
          icon="user"
          value={role}
          options={roles}
          onChange={filter(setRole)}
        />
        <FilterSelect
          label="Plan"
          icon="billing"
          value={plan}
          options={plans}
          onChange={filter(setPlan)}
        />
        <FilterSelect
          label="Signed up"
          icon="calendar"
          value={joined}
          options={periods}
          onChange={filter(setJoined)}
        />
      </div>
      <QueryState
        loadingLabel="Loading users"
        pending={users.isPending}
        error={users.error}
        retry={() => users.refetch()}
      />
      {users.isSuccess && (
        <>
          {users.data.users.length ? (
            <DataTable
              columns={[
                { label: "User" },
                { label: "Plan" },
                { label: "Accounts" },
                { label: "Posts", end: true },
                { label: "Joined" },
                { label: "Actions", hidden: true },
              ]}
            >
              {users.data.users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>
                    <Person
                      name={user.name}
                      note={user.email}
                      image={user.image}
                      to={`/admin/users/${user.id}`}
                    >
                      {user.role === "ADMIN" && <Badge>Admin</Badge>}
                      {user.banned && (
                        <Badge variant="destructive">Banned</Badge>
                      )}
                    </Person>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {getPlan(user.planId).title}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {user.providers.length ? (
                      <span className="flex gap-2">
                        {user.providers.map((provider) => (
                          <Platform key={provider} provider={provider} />
                        ))}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {user.posts}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {date(user.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <RowMenu label={`Actions for ${user.name}`}>
                      <DropdownMenuItem
                        render={<Link to={`/admin/users/${user.id}`} />}
                      >
                        <Icon name="user" />
                        View details
                      </DropdownMenuItem>
                    </RowMenu>
                  </TableCell>
                </TableRow>
              ))}
            </DataTable>
          ) : (
            <EmptyRows>No users match these filters.</EmptyRows>
          )}
          <Pager
            page={page}
            total={users.data.total}
            pageSize={users.data.pageSize}
            noun="user"
            onChange={setPage}
          />
        </>
      )}
    </PageLayout>
  );
}
