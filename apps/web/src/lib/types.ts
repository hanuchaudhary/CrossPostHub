import type { ComponentProps, ReactNode } from "react";

import type { authClient } from "./auth-client";

export type ChannelId =
  | "twitter"
  | "linkedin"
  | "instagram"
  | "threads"
  | "facebook"
  | "bluesky"
  | "pinterest"
  | "tiktok"
  | "mastodon"
  | "telegram";

export type Platform = import("@repo/shared/platforms").Platform;
export type Channel = {
  id: ChannelId;
  name: string;
  icon: string;
  iconClassName?: string;
  locked: boolean;
};
export type ChannelStatus = "locked" | "connected" | "disconnected";
export type ChannelIconProps = {
  channel: Channel;
  connected?: boolean;
  showLock?: boolean;
  size?: number;
  className?: string;
};
export type ChannelTooltipProps = { children: ReactNode; label: string };
export type UiIconName =
  | "arrow"
  | "back"
  | "external"
  | "calendar"
  | "dashboard"
  | "settings"
  | "user"
  | "logout"
  | "plus"
  | "check"
  | "close"
  | "menu"
  | "sparkle"
  | "google"
  | "bell"
  | "search"
  | "image"
  | "send"
  | "link"
  | "clock"
  | "mail"
  | "shield"
  | "more"
  | "code"
  | "layers"
  | "lock"
  | "billing"
  | "edit"
  | "share"
  | "sliders";
export type IconName = UiIconName | ChannelId;
export type IconProps = { name: IconName; size?: number; className?: string };
export type PostStatus = "PENDING" | "SUCCESS" | "FAILED" | "DRAFT";
export type Post = {
  id: string;
  text: string;
  provider: Platform;
  status: PostStatus;
  isScheduled: boolean;
  scheduledFor: string | null;
  createdAt: string;
  mediaKeys: string[];
  groupId?: string | null;
  connectionId?: string | null;
};
export type PostGroups = {
  ScheduledPosts: Post[];
  PendingPosts: Post[];
  FailedPosts: Post[];
  SuccessPosts: Post[];
  DraftPosts: Post[];
};
export type PostInput = {
  text: string;
  providers: Platform[];
  connectionIds?: string[];
  draft?: boolean;
  useQueue?: boolean;
  scheduleAt?: string;
  mediaKeys: string[];
  platformContent?: Partial<
    Record<Platform, { text: string; mediaKeys: string[] }>
  >;
};
export type UploadResponse = { url: string; key: string };
export type MonthlyData = {
  month: string;
  twitter: number;
  linkedin: number;
  instagram: number;
};
export type OverviewResponse = { monthlyData: MonthlyData[] };
export type AdminUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: "USER" | "ADMIN";
  emailVerified: boolean;
  banned: boolean | null;
  createdAt: string;
};
export type AdminUserFilters = {
  search?: string;
  plan?: "free" | "pro" | "premium";
  role?: "USER" | "ADMIN";
  joined?: number;
  page: number;
};
export type AdminUserList = {
  total: number;
  pageSize: number;
  users: (AdminUser & {
    planId: string;
    providers: string[];
    posts: number;
  })[];
};
export type AdminUserDetail = {
  user: AdminUser & { bonusPosts: number; bonusScheduled: number };
  self: boolean;
  paysThroughDodo: boolean;
  usage: BillingUsage;
  connections: {
    id: string;
    provider: string;
    name: string;
    avatarUrl: string | null;
    status: "ACTIVE" | "NEEDS_REAUTH";
  }[];
  posts: {
    id: string;
    text: string | null;
    provider: string | null;
    status: string;
    scheduledFor: string | null;
    createdAt: string;
  }[];
  transactions: {
    id: string;
    amount: number | null;
    currency: string | null;
    status: string;
    createdAt: string;
  }[];
};
export type AdminOwner = {
  id: string;
  name: string;
  email: string;
  image: string | null;
};
export type AdminPostStatus =
  | "scheduled"
  | "pending"
  | "success"
  | "failed"
  | "draft"
  | "stuck";
export type AdminPostFilters = {
  status?: AdminPostStatus;
  platform?: string;
  search?: string;
  page: number;
};
export type AdminPostList = {
  total: number;
  stuck: number;
  pageSize: number;
  posts: {
    id: string;
    text: string | null;
    provider: string | null;
    status: string;
    isScheduled: boolean;
    scheduledFor: string | null;
    createdAt: string;
    error: string | null;
    mediaCount: number;
    stuck: boolean;
    upcoming: boolean;
    user: AdminOwner;
  }[];
};
export type AdminConnectionFilters = {
  status?: "ACTIVE" | "NEEDS_REAUTH";
  platform?: string;
  search?: string;
  page: number;
};
export type AdminConnectionList = {
  total: number;
  needsReauth: number;
  pageSize: number;
  connections: {
    id: string;
    provider: string;
    name: string;
    avatarUrl: string | null;
    status: "ACTIVE" | "NEEDS_REAUTH";
    createdAt: string;
    user: AdminOwner;
  }[];
};
export type AdminPlatforms = {
  platforms: { provider: string; enabled: boolean }[];
};
export type AdminRange = "day" | "week" | "month";
export type AdminPoint = { start: string; value: number };
export type AdminStats = {
  signups: AdminPoint[];
  posts: AdminPoint[];
  platforms: {
    provider: string;
    success: number;
    failed: number;
    pending: number;
  }[];
  revenue: {
    mrr: number;
    paid: { pro: number; premium: number };
    collected: { currency: string; amount: number; refunded: number }[];
  };
};
export type AdminBillingFilters = {
  status?: string;
  source?: "dodo" | "given";
  search?: string;
  page: number;
};
type AdminPage<T> = { total: number; pageSize: number; rows: T[] };
export type AdminTransactions = AdminPage<{
  id: string;
  paymentId: string | null;
  amount: number | null;
  refundedAmount: number | null;
  currency: string | null;
  status: string;
  failureReason: string | null;
  createdAt: string;
  user: AdminOwner;
}>;
export type AdminSubscriptions = AdminPage<{
  id: string;
  planId: string;
  status: string;
  given: boolean;
  nextBillingAt: string | null;
  createdAt: string;
  user: AdminOwner;
}>;
export type AdminWebhooks = AdminPage<{
  id: string;
  type: string;
  createdAt: string;
}>;
export type Announcement = { id: string; message: string };
export type AdminAnnouncement = Announcement & {
  active: boolean;
  createdAt: string;
};
export type AdminContactFilters = {
  status?: "open" | "resolved";
  page: number;
};
export type AdminContact = AdminPage<{
  id: string;
  name: string;
  email: string;
  message: string;
  resolved: boolean;
  createdAt: string;
}> & { open: number };
export type ContactInput = { name: string; email: string; message: string };
export type AdminOverview = {
  users: number;
  newUsers: number;
  posts: number;
  scheduled: number;
  failed: number;
};
export type Notification = {
  id: number;
  type:
    | "POST_STATUS_PROCESSING"
    | "POST_STATUS_SUCCESS"
    | "POST_STATUS_FAILED"
    | "SYSTEM_ALERT";
  message: string;
  read: boolean;
  createdAt: string;
};
export type NotificationsResponse = {
  notifications: Notification[];
  unread: number;
};
export type SubscriptionResponse = {
  status: string;
  subscription?: {
    nextBillingAt?: string | null;
    planId: string;
    dodoSubscriptionId?: string | null;
  };
};
export type BillingUsage = {
  planId: string;
  periodStart: string;
  resetsAt: string;
  posts: { used: number; limit: number | null };
  scheduled: { used: number; limit: number | null };
};
export type Session = typeof authClient.$Infer.Session;
export type User = Session["user"];
export type ConnectedAccount = import("./api/post").SocialConnection & {
  providerId: ChannelId;
};
export type AvatarDefinition = { name: string; url: string };
export type ProfileDraft = { name: string; image: string };
export type PasswordChangeInput = {
  currentPassword: string;
  newPassword: string;
};
export type DisconnectAccountInput = { id: string };
export type Theme = "dark" | "light" | "system";
export type ThemeProviderProps = {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
};
export type ThemeProviderState = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};
export type LabelInputProps = ComponentProps<"input"> & {
  label?: string;
  field?: string;
  corner?: number;
  showcase?: boolean;
  isDisabled?: boolean;
};
export type PageHeadingProps = {
  title?: string;
  description?: string;
  children?: ReactNode;
};
export type QueryStateProps = {
  loadingLabel?: string;
  pending: boolean;
  error: unknown;
  retry: () => void;
};
export type PostListProps = {
  groups: Post[][];
  view?: "list" | "cards";
  compact?: boolean;
  empty?: string;
};
