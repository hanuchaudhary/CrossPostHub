import { useState } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";

import { date } from "@/components/admin/format";
import { MessageForm } from "@/components/admin/message-form";
import { Pager } from "@/components/admin/pager";
import {
  DataTable,
  EmptyRows,
  Person,
  RowMenu,
} from "@/components/admin/table";
import { useConfirm } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { Segmented } from "@/components/ui/segmented";
import { TableCell, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/workspace/common";
import { Panel } from "@/components/workspace/panel";
import {
  deleteContact,
  endAnnouncement,
  errorMessage,
  notifyUsers,
  publishAnnouncement,
  setContactResolved,
} from "@/lib/api";
import { queries, queryClient, queryKeys } from "@/lib/query";
import { toast } from "@/lib/toast";

import { PageLayout } from "../page-layout";

const views = [
  { id: "send", label: "Send" },
  { id: "inbox", label: "Contact inbox" },
] as const;
const statuses = [
  { id: "open", label: "Open" },
  { id: "resolved", label: "Resolved" },
] as const;

export default function AdminMessagesPage() {
  const [view, setView] = useState<(typeof views)[number]["id"]>("send");
  return (
    <PageLayout title="Messages" description="Talk to users and read theirs.">
      <Segmented
        role="tablist"
        label="Message view"
        value={view}
        options={views}
        onChange={setView}
        className="mb-4"
      />
      {view === "send" ? (
        <div className="grid items-start gap-6 pb-6 xl:grid-cols-2">
          <Broadcast />
          <Announcements />
        </div>
      ) : (
        <Inbox />
      )}
    </PageLayout>
  );
}

function Broadcast() {
  const confirm = useConfirm();
  const send = useMutation({
    mutationFn: notifyUsers,
    onSuccess: async ({ sent }) => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.notifications,
      });
      toast.success(`Sent to ${sent} ${sent === 1 ? "user" : "users"}`);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Panel
      id="broadcast-heading"
      title="Notify everyone"
      description="Lands in every user’s notifications. Banned users are skipped."
    >
      <MessageForm
        label="Notification to all users"
        action="Send to all"
        pending={send.isPending}
        onSubmit={(message, clear) =>
          void confirm({
            title: "Notify every user?",
            description: "A sent notification cannot be taken back.",
            confirmLabel: "Send",
            onConfirm: () => send.mutate({ message }, { onSuccess: clear }),
          })
        }
      />
    </Panel>
  );
}

function Announcements() {
  const list = useQuery(queries.adminAnnouncements());
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.adminAnnouncements,
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.announcement }),
    ]);
  const publish = useMutation({
    mutationFn: publishAnnouncement,
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error)),
  });
  const end = useMutation({
    mutationFn: endAnnouncement,
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Panel
      id="announcement-heading"
      title="Announcement banner"
      description="One banner at a time, shown across the workspace."
    >
      <MessageForm
        label="Banner text"
        action="Publish"
        pending={publish.isPending}
        onSubmit={(message, clear) =>
          publish.mutate(message, { onSuccess: clear })
        }
      />
      <QueryState
        loadingLabel="Loading announcements"
        pending={list.isPending}
        error={list.error}
        retry={() => list.refetch()}
      />
      {list.isSuccess && (
        <ul className="px-2">
          {list.data.map((item) => (
            <li
              key={item.id}
              className="flex items-center gap-3 border-t py-2 text-sm"
            >
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block wrap-anywhere">
                  {item.message}
                </span>
                <span className="text-xs text-muted-foreground">
                  {date(item.createdAt)}
                </span>
              </span>
              {item.active && (
                <>
                  <Badge variant="secondary">Live</Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={end.isPending}
                    onClick={() => end.mutate(item.id)}
                  >
                    Take down
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Inbox() {
  const [status, setStatus] =
    useState<(typeof statuses)[number]["id"]>("open");
  const [page, setPage] = useState(1);
  const confirm = useConfirm();
  const inbox = useQuery(queries.adminContact({ status, page }));
  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.adminContact }),
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <section className="pb-6">
      <Segmented
        label="Message status"
        value={status}
        options={statuses}
        onChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
        className="mb-4"
      />
      <QueryState
        loadingLabel="Loading messages"
        pending={inbox.isPending}
        error={inbox.error}
        retry={() => inbox.refetch()}
      />
      {inbox.isSuccess && (
        <>
          {inbox.data.rows.length ? (
            <DataTable
              columns={[
                { label: "From" },
                { label: "Message" },
                { label: "Received" },
                { label: "Actions", hidden: true },
              ]}
            >
              {inbox.data.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Person name={row.name} note={row.email} image={null} />
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <p
                      dir="auto"
                      className="max-w-lg min-w-56 whitespace-pre-wrap wrap-anywhere"
                    >
                      {row.message}
                    </p>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {date(row.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <RowMenu
                      label={`Actions for ${row.name}`}
                      disabled={change.isPending}
                    >
                      <DropdownMenuItem
                        render={<a href={`mailto:${row.email}`} />}
                      >
                        <Icon name="mail" />
                        Reply by email
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() =>
                          change.mutate(() =>
                            setContactResolved(row.id, !row.resolved)
                          )
                        }
                      >
                        <Icon name="check" />
                        {row.resolved ? "Reopen" : "Resolve"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() =>
                          void confirm({
                            title: `Delete the message from ${row.name}?`,
                            description: "This cannot be undone.",
                            confirmLabel: "Delete",
                            destructive: true,
                            onConfirm: () =>
                              change.mutate(() => deleteContact(row.id)),
                          })
                        }
                      >
                        <Icon name="close" />
                        Delete
                      </DropdownMenuItem>
                    </RowMenu>
                  </TableCell>
                </TableRow>
              ))}
            </DataTable>
          ) : (
            <EmptyRows>
              {status === "open" ? "No open messages." : "Nothing resolved yet."}
            </EmptyRows>
          )}
          <Pager
            page={page}
            total={inbox.data.total}
            pageSize={inbox.data.pageSize}
            noun="message"
            onChange={setPage}
          />
        </>
      )}
    </section>
  );
}
