import { useState } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";

import { useConfirm } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Icon, type IconName } from "@/components/ui/icon";
import { QueryState } from "@/components/workspace/common";
import {
  clearNotifications,
  deleteNotification,
  errorMessage,
  markNotificationRead,
  markNotificationsRead,
} from "@/lib/api";
import { queries, queryClient, queryKeys } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";

import { PageLayout } from "../page-layout";

const kinds: Record<Notification["type"], { icon: IconName; tone: string }> = {
  POST_STATUS_SUCCESS: {
    icon: "check",
    tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  POST_STATUS_FAILED: {
    icon: "close",
    tone: "bg-destructive/10 text-destructive",
  },
  POST_STATUS_PROCESSING: {
    icon: "clock",
    tone: "bg-secondary text-muted-foreground",
  },
  SYSTEM_ALERT: {
    icon: "bell",
    tone: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
};

function dayOf(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return "Earlier";
}

export default function InboxPage() {
  const inbox = useQuery(queries.notifications());
  const confirm = useConfirm();
  const [view, setView] = useState<"all" | "unread">("all");
  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
    onError: (error) => toast.error(errorMessage(error)),
  });
  const items = inbox.data?.notifications ?? [];
  const unread = inbox.data?.unread ?? 0;
  const shown = view === "all" ? items : items.filter((item) => !item.read);
  const days = ["Today", "Yesterday", "Earlier"]
    .map((day) => ({
      day,
      items: shown.filter((item) => dayOf(item.createdAt) === day),
    }))
    .filter((group) => group.items.length);

  return (
    <PageLayout centered title="Inbox">
      <QueryState
        loadingLabel="Loading inbox"
        pending={inbox.isPending}
        error={inbox.error}
        retry={() => inbox.refetch()}
      />
      {inbox.isSuccess && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterTabs
              label="Inbox filter"
              value={view}
              options={[
                { key: "all", label: "All" },
                { key: "unread", label: "Unread", count: unread },
              ]}
              onChange={setView}
            />
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={change.isPending || !unread}
                onClick={() => change.mutate(markNotificationsRead)}
              >
                Mark all as read
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={change.isPending || !items.length}
                onClick={() =>
                  void confirm({
                    title: "Clear your inbox?",
                    description: "Every message is deleted for good.",
                    confirmLabel: "Clear",
                    destructive: true,
                    onConfirm: () => change.mutate(clearNotifications),
                  })
                }
              >
                Clear all
              </Button>
            </div>
          </div>
          {days.length ? (
            days.map((group) => (
              <section key={group.day} className="space-y-2">
                <h2 className="text-xs font-medium text-muted-foreground">
                  {group.day}
                </h2>
                <ul className="divide-y overflow-hidden rounded-2xl ring-1 ring-border">
                  {group.items.map((item) => (
                    <li
                      key={item.id}
                      className={cn(
                        "flex items-center gap-3 p-3",
                        !item.read && "bg-secondary/50"
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-9 shrink-0 place-items-center rounded-xl",
                          kinds[item.type].tone
                        )}
                      >
                        <Icon name={kinds[item.type].icon} size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          dir="auto"
                          className={cn(
                            "text-sm wrap-anywhere",
                            !item.read && "font-medium"
                          )}
                        >
                          {!item.read && (
                            <span className="sr-only">Unread: </span>
                          )}
                          {item.message}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(item.createdAt).toLocaleString([], {
                            day: "numeric",
                            month: "short",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                      {!item.read && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Mark as read"
                          title="Mark as read"
                          disabled={change.isPending}
                          onClick={() =>
                            change.mutate(() => markNotificationRead(item.id))
                          }
                        >
                          <Icon name="check" size={14} />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete"
                        title="Delete"
                        disabled={change.isPending}
                        onClick={() =>
                          change.mutate(() => deleteNotification(item.id))
                        }
                      >
                        <Icon name="close" size={14} />
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon name="bell" />
                </EmptyMedia>
                <EmptyTitle>
                  {view === "unread" ? "You’re all caught up." : "No messages."}
                </EmptyTitle>
                <EmptyDescription>
                  Post updates and announcements land here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      )}
    </PageLayout>
  );
}
