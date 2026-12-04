import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useMutation, useQuery } from "@tanstack/react-query";

import { getPlan } from "@repo/shared/pricing";

import { UsageMeter } from "@/components/account/usage-meter";
import { date, money } from "@/components/admin/format";
import { MessageForm } from "@/components/admin/message-form";
import { DataTable, Person, Platform } from "@/components/admin/table";
import { useConfirm } from "@/components/confirm-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { TableCell, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/workspace/common";
import { Panel } from "@/components/workspace/panel";
import {
  deleteUser,
  errorMessage,
  notifyUsers,
  setUserPlan,
  setUserQuota,
  setUserRole,
  userAction,
} from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { queries, queryClient, queryKeys } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { AdminUserDetail } from "@/lib/types";

import { PageLayout } from "../page-layout";

export default function AdminUserPage() {
  const { id = "" } = useParams();
  const detail = useQuery(queries.adminUser(id));

  return (
    <PageLayout
      title={detail.data?.user.name ?? "User"}
      description={detail.data?.user.email}
      actions={
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link to="/admin/users" />}
        >
          <Icon name="back" /> All users
        </Button>
      }
    >
      <QueryState
        loadingLabel="Loading user"
        pending={detail.isPending}
        error={detail.error}
        retry={() => detail.refetch()}
      />
      {detail.isSuccess && <UserDetail key={id} detail={detail.data} />}
    </PageLayout>
  );
}

function UserDetail({ detail }: { detail: AdminUserDetail }) {
  const { user, self, usage, paysThroughDodo } = detail;
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [bonusPosts, setBonusPosts] = useState(String(user.bonusPosts));
  const [bonusScheduled, setBonusScheduled] = useState(
    String(user.bonusScheduled)
  );
  const change = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string }) =>
      run(),
    onSuccess: async (_, { done }) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers });
      toast.success(done);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const apply = (run: () => Promise<unknown>, done: string) =>
    change.mutate({ run, done });
  const ask = (
    title: string,
    description: string,
    confirmLabel: string,
    onConfirm: () => unknown,
    destructive = false
  ) =>
    void confirm({
      title,
      description,
      confirmLabel,
      destructive,
      onConfirm,
    });

  async function impersonate() {
    const result = await authClient.admin.impersonateUser({ userId: user.id });
    if (result.error) {
      toast.error(result.error.message ?? "Couldn’t log in as this user");
      return;
    }
    window.location.assign("/dashboard");
  }

  async function remove() {
    try {
      await deleteUser(user.id);
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
    queryClient.removeQueries({
      queryKey: [...queryKeys.adminUsers, user.id],
    });
    await queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers });
    toast.success("User deleted");
    void navigate("/admin/users", { replace: true });
  }

  const planId = usage.planId;
  const busy = change.isPending;

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-center gap-2">
        <Avatar size="lg">
          <AvatarImage
            src={user.image || undefined}
            referrerPolicy="no-referrer"
          />
          <AvatarFallback>{user.name.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        {user.banned && <Badge variant="destructive">Banned</Badge>}
        {user.role === "ADMIN" && <Badge>Admin</Badge>}
        <Badge variant="secondary">{getPlan(planId).title}</Badge>
        <Badge variant="outline">
          {user.emailVerified ? "Email verified" : "Email not verified"}
        </Badge>
        <span className="text-xs text-muted-foreground">
          Joined {date(user.createdAt)}
        </span>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel
          id="access-heading"
          title="Access"
          description="Role, sign in and account."
        >
          <div className="space-y-4 p-2">
            {!user.emailVerified && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  apply(
                    () => userAction(user.id, "verify-email"),
                    "Email verified"
                  )
                }
              >
                Verify email
              </Button>
            )}
            {self ? (
              <p className="text-sm text-muted-foreground">
                This is your account. You can’t demote, ban or delete it.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm">Role</span>
                  <Segmented
                    label="Role"
                    value={user.role}
                    options={[
                      { id: "USER", label: "User" },
                      { id: "ADMIN", label: "Admin" },
                    ]}
                    onChange={(role) => {
                      if (role === user.role) return;
                      const save = () =>
                        apply(
                          () => setUserRole(user.id, role),
                          "Role changed"
                        );
                      if (role === "USER") {
                        save();
                        return;
                      }
                      ask(
                        `Make ${user.name} an admin?`,
                        "They get full access to every account and no plan limits.",
                        "Make admin",
                        save
                      );
                    }}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {!user.banned && user.role !== "ADMIN" && (
                    <Button
                      variant="secondary"
                      onClick={() => void impersonate()}
                    >
                      Log in as user
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      apply(
                        () => userAction(user.id, "logout"),
                        "Signed out everywhere"
                      )
                    }
                  >
                    Force sign out
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      user.banned
                        ? apply(
                            () => userAction(user.id, "unban"),
                            "Ban removed"
                          )
                        : ask(
                            `Ban ${user.name}?`,
                            "They are signed out, can’t sign in, and queued posts that come due fail.",
                            "Ban",
                            () =>
                              apply(
                                () => userAction(user.id, "ban"),
                                "User banned"
                              ),
                            true
                          )
                    }
                  >
                    {user.banned ? "Unban" : "Ban"}
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() =>
                      ask(
                        `Delete ${user.name}?`,
                        "Their posts, media, connections and payment history are removed for good.",
                        "Delete user",
                        remove,
                        true
                      )
                    }
                  >
                    Delete
                  </Button>
                </div>
              </>
            )}
          </div>
        </Panel>

        <Panel
          id="plan-heading"
          title="Plan and quota"
          description="Plans given here move no money."
        >
          <div className="space-y-5 p-2">
            {user.role === "ADMIN" ? (
              <p className="text-sm text-muted-foreground">
                Admins have no plan limits.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm">Plan</span>
                  {paysThroughDodo ? (
                    <span className="text-sm text-muted-foreground">
                      Pays through Dodo. Change it there.
                    </span>
                  ) : (
                    <Segmented
                      label="Plan"
                      value={planId}
                      options={[
                        { id: "free", label: "Free" },
                        { id: "pro", label: "Pro" },
                        { id: "premium", label: "Premium" },
                      ]}
                      onChange={(next) => {
                        if (next === planId || busy) return;
                        apply(
                          () =>
                            setUserPlan(
                              user.id,
                              next === "pro" || next === "premium"
                                ? next
                                : null
                            ),
                          "Plan changed"
                        );
                      }}
                    />
                  )}
                </div>
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    apply(
                      () =>
                        setUserQuota(user.id, {
                          bonusPosts: Number(bonusPosts),
                          bonusScheduled: Number(bonusScheduled),
                        }),
                      "Quota saved"
                    );
                  }}
                >
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Extra posts
                    <Input
                      type="number"
                      min={0}
                      max={100000}
                      required
                      value={bonusPosts}
                      onChange={(event) => setBonusPosts(event.target.value)}
                      className="w-28"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Extra scheduled
                    <Input
                      type="number"
                      min={0}
                      max={100000}
                      required
                      value={bonusScheduled}
                      onChange={(event) =>
                        setBonusScheduled(event.target.value)
                      }
                      className="w-28"
                    />
                  </label>
                  <Button type="submit" variant="secondary" disabled={busy}>
                    Save
                  </Button>
                </form>
              </>
            )}
            <UsageMeter label="Posts this month" {...usage.posts} />
            <UsageMeter label="Scheduled this month" {...usage.scheduled} />
            {user.role !== "ADMIN" && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  apply(
                    () => userAction(user.id, "reset-usage"),
                    "Usage reset"
                  )
                }
              >
                Reset usage
              </Button>
            )}
          </div>
        </Panel>

        <Panel
          id="connections-heading"
          title="Connections"
          description="Linked social accounts."
        >
          {detail.connections.length ? (
            <DataTable
              columns={[
                { label: "Account" },
                { label: "Platform" },
                { label: "Status" },
              ]}
            >
              {detail.connections.map((connection) => (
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
                </TableRow>
              ))}
            </DataTable>
          ) : (
            <Nothing>No accounts connected.</Nothing>
          )}
        </Panel>

        <Panel
          id="notify-heading"
          title="Send a notification"
          description="Only this user sees it."
        >
          <MessageForm
            label="Notification to this user"
            action="Send"
            pending={change.isPending}
            onSubmit={(message, clear) =>
              apply(async () => {
                await notifyUsers({ message, userId: user.id });
                clear();
              }, "Notification sent")
            }
          />
        </Panel>

        <Panel
          id="payments-heading"
          title="Payments"
          description="Last 10 transactions."
        >
          {detail.transactions.length ? (
            <DataTable
              columns={[
                { label: "Amount" },
                { label: "Status" },
                { label: "Date" },
              ]}
            >
              {detail.transactions.map((transaction) => (
                <TableRow key={transaction.id}>
                  <TableCell className="font-medium tabular-nums">
                    {money(transaction.amount, transaction.currency)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {transaction.status.toLowerCase()}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {date(transaction.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </DataTable>
          ) : (
            <Nothing>No payments yet.</Nothing>
          )}
        </Panel>

        <Panel id="posts-heading" title="Posts" description="Last 10 posts.">
          {detail.posts.length ? (
            <DataTable
              columns={[
                { label: "Platform" },
                { label: "Caption" },
                { label: "Status" },
                { label: "Date" },
              ]}
            >
              {detail.posts.map((post) => (
                <TableRow key={post.id}>
                  <TableCell>
                    <Platform provider={post.provider} />
                  </TableCell>
                  <TableCell className="max-w-40 truncate">
                    {post.text || "No caption"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {post.status.toLowerCase()}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {date(post.scheduledFor ?? post.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </DataTable>
          ) : (
            <Nothing>No posts yet.</Nothing>
          )}
        </Panel>
      </div>
    </div>
  );
}

const Nothing = ({ children }: { children: string }) => (
  <p className="px-2 py-6 text-center text-sm text-muted-foreground">
    {children}
  </p>
);
