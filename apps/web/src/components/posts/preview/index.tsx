import type { ComponentType } from "react";

import type { Platform } from "@/lib/types";

import type { PostPreviewProps } from "./common";
import {
  BlueskyPreview,
  FacebookPreview,
  MastodonPreview,
  ThreadsPreview,
} from "./feed";
import { InstagramPreview } from "./instagram";
import { LinkedInPreview } from "./linkedin";
import { TwitterPreview } from "./twitter";
import { PinterestPreview, TelegramPreview, TikTokPreview } from "./visual";

const PREVIEWS: Record<Platform, ComponentType<PostPreviewProps>> = {
  twitter: TwitterPreview,
  linkedin: LinkedInPreview,
  instagram: InstagramPreview,
  threads: ThreadsPreview,
  facebook: FacebookPreview,
  bluesky: BlueskyPreview,
  mastodon: MastodonPreview,
  pinterest: PinterestPreview,
  tiktok: TikTokPreview,
  telegram: TelegramPreview,
};

export function PostPreview({
  platform,
  ...props
}: PostPreviewProps & { platform: Platform }) {
  const Preview = PREVIEWS[platform];
  return <Preview {...props} />;
}
