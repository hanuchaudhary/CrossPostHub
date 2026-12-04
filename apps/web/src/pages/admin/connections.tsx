import { useState } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";

import { PLATFORMS } from "@repo/shared/platforms";

import { FilterSelect, SearchInput } from "@/components/admin/filters";
import { date } from "@/components/admin/format";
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
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { TableCell, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/workspace/common";
import { Panel } from "@/components/workspace/panel";
import {
  errorMessage,
  removeAnyConnection,
  setPlatformEnabled,
} from "@/lib/api";
import { queries, queryClient, queryKeys } from "@/lib/query";
import { toast } from "@/lib/toast";

import { PageLayout } from "../page-layout";

const statuses = [
  { id: "", label: "All statuses" },
  { id: "ACTIVE", label: "Active" },
  { id: "NEEDS_REAUTH", label: "Needs sign in" },
] as const;
const platforms = [
  { id: "", label: "All platforms" },
  ...PLATFORMS.map((id) => ({
    id: id === "twitter" ? "x" : id,
    label: platformName(id),
    icon: id,
  })),
];

export default function AdminConnectionsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<(typeof statuses)[number]["id"]>("");
  const [platform, setPlatform] = useState("");
  const [page, setPage] = useState(1);
  const confirm = useConfirm();
  const connections = useQuery(
    queries.adminConnections({
      search: search.trim() || undefined,
      status: status || undefined,
      platform: platform || undefined,
      page,
    })
  );
  const disconnect = useMutation({
    mutationFn: removeAnyConnection,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.adminConnections,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers }),
        queryClient.invalidateQueries({ queryKey: queryKeys.accounts }),
      ]);
      toast.success("Account disconnected");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const filter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };
  const needsReauth = connections.data?.needsReauth ?? 0;

  return (
    <PageLayout
      title="All connections"
      description="Social accounts linked by users."
    >
      <div className="space-y-6">
        <PlatformSwitches />
        <section>
          <div className="mb-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <SearchInput
                label="Search by owner name or email"
                value={search}
                onChange={filter(setSearch)}
              />
              <FilterSelect
                label="Status"
                icon="check"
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
            {needsReauth > 0 && (
              <p role="status" className="text-sm text-destructive">
                {needsReauth}{" "}
                {needsReauth === 1 ? "account needs" : "accounts need"} the owner
                to sign in again.
              </p>
            )}
          </div>
          <QueryState
            loadingLabel="Loading connections"
            pending={connections.isPending}
            error={connections.error}
            retry={() => connections.refetch()}
          />
          {connections.isSuccess && (
            <>
              {connections.data.connections.length ? (
                <DataTable
                  columns={[
                    { label: "Account" },
                    { label: "Platform" },
                    { label: "Owner" },
                    { label: "Status" },
                    { label: "Connected" },
                    { label: "Actions", hidden: true },
                  ]}
                >
                  {connections.data.connections.map((connection) => (
                    <TableRow key={connection.id}>
                      <TableCell>
                        <Person
                          name={connection.name}
                          image={connection.avatarUrl}
                        />
                      </TableCell>
                      <TableCell>
                        <Platform provider={connection.provider} label />
                      </TableCell>
                      <TableCell>
                        <Person
                          name={connection.user.name}
                          note={connection.user.email}
                          image={connection.user.image}
                          to={`/admin/users/${connection.user.id}`}
                        />
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            connection.status === "ACTIVE"
                              ? "secondary"
                              : "destructive"
                          }
                        >
                          {connection.status === "ACTIVE"
                            ? "Active"
                            : "Needs sign in"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {date(connection.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <RowMenu
                          label={`Actions for ${connection.name}`}
                          disabled={disconnect.isPending}
                        >
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() =>
                              void confirm({
                                title: `Disconnect ${connection.name}?`,
                                description: `${connection.user.name} can no longer post to it until they connect it again.`,
                                confirmLabel: "Disconnect",
                                destructive: true,
                                onConfirm: () =>
                                  disconnect.mutate(connection.id),
                              })
                            }
                          >
                            Disconnect
                          </DropdownMenuItem>
                        </RowMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </DataTable>
              ) : (
                <EmptyRows>No connections match these filters.</EmptyRows>
              )}
              <Pager
                page={page}
                total={connections.data.total}
                pageSize={connections.data.pageSize}
                noun="connection"
                onChange={setPage}
              />
            </>
          )}
        </section>
      </div>
    </PageLayout>
  );
}

function PlatformSwitches() {
  const list = useQuery(queries.adminPlatforms());
  const change = useMutation({
    mutationFn: ({
      provider,
      enabled,
    }: {
      provider: string;
      enabled: boolean;
    }) => setPlatformEnabled(provider, enabled),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.adminPlatforms }),
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Panel
      id="platforms-heading"
      title="Platforms"
      description="Off stops new connections and publishing for everyone. Posts due meanwhile fail."
    >
      <QueryState
        loadingLabel="Loading platforms"
        pending={list.isPending}
        error={list.error}
        retry={() => list.refetch()}
      />
      {list.isSuccess && (
        <ul className="grid gap-x-6 p-2 sm:grid-cols-2 xl:grid-cols-5">
          {list.data.map(({ provider, enabled }) => (
            <li
              key={provider}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <Platform provider={provider} label />
              <Switch
                aria-label={`${platformName(provider)} publishing`}
                checked={enabled}
                disabled={change.isPending}
                onCheckedChange={(next) =>
                  change.mutate({ provider, enabled: next })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
