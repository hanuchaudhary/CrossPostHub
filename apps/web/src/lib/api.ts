import axios from "axios";

import type { PostingSlot } from "@repo/shared/slots";

import type { SocialConnection } from "./api/post";
import { authClient } from "./auth-client";
import { getChannel } from "./constants";
import type {
  BillingUsage,
  ConnectedAccount,
  NotificationsResponse,
  AdminAnnouncement,
  AdminBillingFilters,
  AdminContact,
  AdminContactFilters,
  Announcement,
  ContactInput,
  AdminConnectionFilters,
  AdminConnectionList,
  AdminOverview,
  AdminPlatforms,
  AdminPostFilters,
  AdminPostList,
  AdminRange,
  AdminStats,
  AdminSubscriptions,
  AdminTransactions,
  AdminWebhooks,
  AdminUserDetail,
  AdminUserFilters,
  AdminUserList,
  OverviewResponse,
  Platform,
  Post,
  PostGroups,
  PostInput,
  SubscriptionResponse,
  UploadResponse,
} from "./types";

export const api = axios.create({
  baseURL: `${(import.meta.env.VITE_API_URL || "http://localhost:8787").replace(/\/$/, "")}/api`,
  withCredentials: true,
});
export const getPosts = async (offset = 0) =>
  (await api.get<PostGroups>("/post", { params: { limit: 50, offset } })).data;
export const getAllPosts = async () => {
  const collected = new Map<string, Post>();
  for (let offset = 0; ; offset += 50) {
    const groups = await getPosts(offset);
    const page = [
      ...new Map(
        Object.values(groups)
          .flat()
          .map((post) => [post.id, post])
      ).values(),
    ];
    page.forEach((post) => collected.set(post.id, post));
    if (page.length < 50) break;
  }
  return [...collected.values()];
};
export const createPost = async ({
  text,
  providers,
  connectionIds,
  draft,
  useQueue,
  scheduleAt,
  mediaKeys,
  platformContent,
}: PostInput) => {
  if (
    providers.some((provider) => {
      const channel = getChannel(provider);
      return !channel || channel.locked;
    })
  )
    throw new Error("A selected publishing channel is locked.");
  const form = new FormData();
  form.set("postText", text);
  form.set("providers", JSON.stringify(providers));
  if (connectionIds) form.set("connectionIds", JSON.stringify(connectionIds));
  form.set("mediaKeys", JSON.stringify(mediaKeys));
  if (platformContent)
    form.set("platformContent", JSON.stringify(platformContent));
  if (draft) form.set("draft", "true");
  if (useQueue) form.set("useQueue", "true");
  if (scheduleAt) form.set("scheduleAt", scheduleAt);
  return (await api.post("/post", form)).data;
};
export const updatePost = async (
  id: string,
  changes: { text?: string; mediaKeys?: string[]; scheduledAt?: string }
) => (await api.patch(`/post/${encodeURIComponent(id)}`, changes)).data;
export const deletePost = async (id: string) =>
  (await api.delete(`/post/${encodeURIComponent(id)}`)).data;
export const adaptCaptions = async (text: string, platforms: Platform[]) =>
  (
    await api.post<{
      captions: Partial<Record<Platform, string>>;
      dropped: Platform[];
    }>("/ai/captions", { text, platforms })
  ).data;
export const getSlots = async () =>
  (await api.get<{ slots: PostingSlot[] }>("/slots")).data.slots;
export const saveSlots = async (slots: PostingSlot[]) =>
  (await api.put<{ slots: PostingSlot[] }>("/slots", { slots })).data.slots;

export const retryPost = async (id: string) =>
  (await api.post(`/post/${encodeURIComponent(id)}/retry`)).data;
export const uploadMedia = async (
  file: File,
  options: {
    signal?: AbortSignal;
    onProgress?: (percent: number) => void;
  } = {}
) => {
  const { data } = await api.post<UploadResponse>(
    "/post/preSignedUrl",
    {
      fileName: file.name,
      fileType: file.type,
      fileSize: file.size,
    },
    { signal: options.signal }
  );
  try {
    await api.put(data.url, file, {
      headers: { "Content-Type": file.type },
      signal: options.signal,
      onUploadProgress: (event) => {
        if (event.total)
          options.onProgress?.(
            Math.min(99, Math.round((event.loaded / event.total) * 100))
          );
      },
    });
    return data.key;
  } catch (error) {
    // An aborted or failed PUT may have left a partial object. Cleanup must not
    // share the aborted signal, and must not replace the original error.
    await deleteMedia(data.key).catch(() => undefined);
    throw error;
  }
};
export const mediaUrl = (key: string) =>
  `${api.defaults.baseURL}/media/file?${new URLSearchParams({ key })}`;
export const isVideoKey = (key: string) =>
  /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(key);
export const deleteMedia = async (mediaKey: string) =>
  (await api.post("/post/delete/media", { mediaKey })).data;
export const getOverview = async () =>
  (await api.get<OverviewResponse>("/user")).data;
export const getAdminOverview = async () =>
  (await api.get<AdminOverview>("/admin/overview")).data;
export const getAdminUsers = async (filters: AdminUserFilters) =>
  (await api.get<AdminUserList>("/admin/users", { params: filters })).data;
const adminUser = (id: string) => `/admin/users/${encodeURIComponent(id)}`;
export const getAdminUser = async (id: string) =>
  (await api.get<AdminUserDetail>(adminUser(id))).data;
export const setUserRole = async (id: string, role: "USER" | "ADMIN") =>
  api.patch(`${adminUser(id)}/role`, { role });
export const setUserPlan = async (
  id: string,
  planId: "pro" | "premium" | null
) => api.put(`${adminUser(id)}/plan`, { planId });
export const setUserQuota = async (
  id: string,
  quota: { bonusPosts: number; bonusScheduled: number }
) => api.put(`${adminUser(id)}/quota`, quota);
export const userAction = async (
  id: string,
  action: "ban" | "unban" | "logout" | "verify-email" | "reset-usage"
) => api.post(`${adminUser(id)}/${action}`);
export const deleteUser = async (id: string) => api.delete(adminUser(id));
export const getAdminPosts = async (filters: AdminPostFilters) =>
  (await api.get<AdminPostList>("/admin/posts", { params: filters })).data;
export const retryAnyPost = async (id: string) =>
  api.post(`/admin/posts/${encodeURIComponent(id)}/retry`);
export const cancelAnyPost = async (id: string) =>
  api.post(`/admin/posts/${encodeURIComponent(id)}/cancel`);
export const removeAnyPost = async (id: string) =>
  api.delete(`/admin/posts/${encodeURIComponent(id)}`);
export const getAdminConnections = async (filters: AdminConnectionFilters) =>
  (
    await api.get<AdminConnectionList>("/admin/connections", {
      params: filters,
    })
  ).data;
export const removeAnyConnection = async (id: string) =>
  api.delete(`/admin/connections/${encodeURIComponent(id)}`);
export const getAdminPlatforms = async () =>
  (await api.get<AdminPlatforms>("/admin/platforms")).data.platforms;
export const setPlatformEnabled = async (provider: string, enabled: boolean) =>
  api.put(`/admin/platforms/${encodeURIComponent(provider)}`, { enabled });
export const getAdminStats = async (range: AdminRange) =>
  (await api.get<AdminStats>("/admin/stats", { params: { range } })).data;
export const getAdminTransactions = async (filters: AdminBillingFilters) =>
  (
    await api.get<AdminTransactions>("/admin/billing/transactions", {
      params: filters,
    })
  ).data;
export const getAdminSubscriptions = async (filters: AdminBillingFilters) =>
  (
    await api.get<AdminSubscriptions>("/admin/billing/subscriptions", {
      params: filters,
    })
  ).data;
export const getAdminWebhooks = async (page: number) =>
  (await api.get<AdminWebhooks>("/admin/billing/webhooks", { params: { page } }))
    .data;
export const getAnnouncement = async () =>
  (await api.get<{ announcement: Announcement | null }>("/announcement")).data
    .announcement;
export const sendContact = async (input: ContactInput) =>
  api.post("/contact", input);
export const notifyUsers = async (input: {
  message: string;
  userId?: string;
}) =>
  (await api.post<{ sent: number }>("/admin/messages/notify", input)).data;
export const getAdminAnnouncements = async () =>
  (
    await api.get<{ announcements: AdminAnnouncement[] }>(
      "/admin/messages/announcements"
    )
  ).data.announcements;
export const publishAnnouncement = async (message: string) =>
  api.post("/admin/messages/announcements", { message });
export const endAnnouncement = async (id: string) =>
  api.patch(`/admin/messages/announcements/${encodeURIComponent(id)}`);
export const getAdminContact = async (filters: AdminContactFilters) =>
  (
    await api.get<AdminContact>("/admin/messages/contact", { params: filters })
  ).data;
export const setContactResolved = async (id: string, resolved: boolean) =>
  api.patch(`/admin/messages/contact/${encodeURIComponent(id)}`, { resolved });
export const deleteContact = async (id: string) =>
  api.delete(`/admin/messages/contact/${encodeURIComponent(id)}`);
export const getNotifications = async () =>
  (await api.get<NotificationsResponse>("/notifications")).data;
export const markNotificationRead = async (notificationId: number) =>
  api.post("/notifications", { notificationId });
export const deleteNotification = async (notificationId: number) =>
  api.delete("/notifications", { params: { notificationId } });
export const clearNotifications = async () => api.put("/notifications/clear");
export const markNotificationsRead = async () =>
  (await api.put("/notifications")).data;
export const getSubscription = async () =>
  (await api.get<SubscriptionResponse>("/payment/subscription")).data;
export const getBillingUsage = async () =>
  (await api.get<BillingUsage>("/payment/usage")).data;
export const openBillingPortal = async () => {
  const { data } = await api.get<{ url: string; redirect: boolean }>(
    "/auth/dodopayments/customer/portal"
  );
  if (!data.url || !data.redirect)
    throw new Error("Couldn’t open billing. Please try again.");
  window.location.assign(data.url);
};
export const startPlanCheckout = async (planId: string) => {
  const { data } = await api.post<{ checkout_url: string }>(
    "/payment/subscribe",
    { planId }
  );
  if (!data.checkout_url)
    throw new Error("Couldn’t open checkout. Please try again.");
  window.location.assign(data.checkout_url);
};
export const getAccounts = async (): Promise<ConnectedAccount[]> => {
  const { data } = await api.get<SocialConnection[]>("/post/connections");
  if (!Array.isArray(data))
    throw new Error("Couldn’t load your connections. Please try again.");
  return data.map((connection) => ({
    ...connection,
    providerId: connection.provider === "x" ? "twitter" : connection.provider,
  }));
};
export function errorMessage(error: unknown) {
  if (axios.isAxiosError(error))
    return (
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message
    );
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}
export const signIn = authClient.signIn;
export const signUp = authClient.signUp;
export const signOut = authClient.signOut;
export const requestPasswordReset = authClient.requestPasswordReset;
export const resetPassword = authClient.resetPassword;
export const sendVerificationEmail = authClient.sendVerificationEmail;
export const verifyEmail = authClient.verifyEmail;
export const updateProfile = authClient.updateUser;
export const changePassword = authClient.changePassword;
