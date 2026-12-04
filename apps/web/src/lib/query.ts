import {
  keepPreviousData,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";

import type {
  AdminBillingFilters,
  AdminContactFilters,
  AdminConnectionFilters,
  AdminRange,
  AdminPostFilters,
  AdminUserFilters,
} from "./types";
import {
  getAccounts,
  getAdminConnections,
  getAdminOverview,
  getAdminPlatforms,
  getAdminAnnouncements,
  getAdminContact,
  getAdminPosts,
  getAnnouncement,
  getAdminStats,
  getAdminSubscriptions,
  getAdminTransactions,
  getAdminWebhooks,
  getAdminUser,
  getAdminUsers,
  getAllPosts,
  getBillingUsage,
  getNotifications,
  getOverview,
  getSlots,
  getSubscription,
} from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
    mutations: { retry: 0 },
  },
});
export const queryKeys = {
  posts: ["posts"] as const,
  accounts: ["accounts"] as const,
  overview: ["overview"] as const,
  notifications: ["notifications"] as const,
  subscription: ["subscription"] as const,
  billingUsage: ["billingUsage"] as const,
  slots: ["slots"] as const,
  adminOverview: ["admin", "overview"] as const,
  adminUsers: ["admin", "users"] as const,
  adminPosts: ["admin", "posts"] as const,
  adminConnections: ["admin", "connections"] as const,
  adminPlatforms: ["admin", "platforms"] as const,
  adminAnnouncements: ["admin", "announcements"] as const,
  adminContact: ["admin", "contact"] as const,
  announcement: ["announcement"] as const,
  adminStats: ["admin", "stats"] as const,
  adminBilling: ["admin", "billing"] as const,
};
export const queries = {
  billingUsage: () =>
    queryOptions({
      queryKey: queryKeys.billingUsage,
      queryFn: getBillingUsage,
    }),
  posts: () =>
    queryOptions({
      queryKey: queryKeys.posts,
      queryFn: getAllPosts,
      refetchInterval: 30_000,
    }),
  accounts: () =>
    queryOptions({ queryKey: queryKeys.accounts, queryFn: getAccounts }),
  overview: () =>
    queryOptions({ queryKey: queryKeys.overview, queryFn: getOverview }),
  notifications: () =>
    queryOptions({
      queryKey: queryKeys.notifications,
      queryFn: getNotifications,
      refetchInterval: 60_000,
    }),
  subscription: () =>
    queryOptions({
      queryKey: queryKeys.subscription,
      queryFn: getSubscription,
    }),
  slots: () => queryOptions({ queryKey: queryKeys.slots, queryFn: getSlots }),
  adminUsers: (filters: AdminUserFilters) =>
    queryOptions({
      queryKey: [...queryKeys.adminUsers, "list", filters],
      queryFn: () => getAdminUsers(filters),
      placeholderData: keepPreviousData,
    }),
  adminUser: (id: string) =>
    queryOptions({
      queryKey: [...queryKeys.adminUsers, id],
      queryFn: () => getAdminUser(id),
    }),
  adminPosts: (filters: AdminPostFilters) =>
    queryOptions({
      queryKey: [...queryKeys.adminPosts, filters],
      queryFn: () => getAdminPosts(filters),
      placeholderData: keepPreviousData,
    }),
  adminConnections: (filters: AdminConnectionFilters) =>
    queryOptions({
      queryKey: [...queryKeys.adminConnections, filters],
      queryFn: () => getAdminConnections(filters),
      placeholderData: keepPreviousData,
    }),
  adminPlatforms: () =>
    queryOptions({
      queryKey: queryKeys.adminPlatforms,
      queryFn: getAdminPlatforms,
    }),
  adminStats: (range: AdminRange) =>
    queryOptions({
      queryKey: [...queryKeys.adminStats, range],
      queryFn: () => getAdminStats(range),
      placeholderData: keepPreviousData,
    }),
  adminTransactions: (filters: AdminBillingFilters) =>
    queryOptions({
      queryKey: [...queryKeys.adminBilling, "transactions", filters],
      queryFn: () => getAdminTransactions(filters),
      placeholderData: keepPreviousData,
    }),
  adminSubscriptions: (filters: AdminBillingFilters) =>
    queryOptions({
      queryKey: [...queryKeys.adminBilling, "subscriptions", filters],
      queryFn: () => getAdminSubscriptions(filters),
      placeholderData: keepPreviousData,
    }),
  adminWebhooks: (page: number) =>
    queryOptions({
      queryKey: [...queryKeys.adminBilling, "webhooks", page],
      queryFn: () => getAdminWebhooks(page),
      placeholderData: keepPreviousData,
    }),
  announcement: () =>
    queryOptions({
      queryKey: queryKeys.announcement,
      queryFn: getAnnouncement,
      staleTime: 60_000,
    }),
  adminAnnouncements: () =>
    queryOptions({
      queryKey: queryKeys.adminAnnouncements,
      queryFn: getAdminAnnouncements,
    }),
  adminContact: (filters: AdminContactFilters) =>
    queryOptions({
      queryKey: [...queryKeys.adminContact, filters],
      queryFn: () => getAdminContact(filters),
      placeholderData: keepPreviousData,
    }),
  adminOverview: () =>
    queryOptions({
      queryKey: queryKeys.adminOverview,
      queryFn: getAdminOverview,
    }),
};
export const mutationKeys = {
  createPost: ["createPost"],
  profile: ["profile"],
  password: ["password"],
  disconnect: ["disconnect"],
  notificationsRead: ["notifications", "read"],
};
export const refreshPosts = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.posts }),
    queryClient.invalidateQueries({ queryKey: queryKeys.overview }),
    queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
    queryClient.invalidateQueries({ queryKey: queryKeys.billingUsage }),
  ]);
