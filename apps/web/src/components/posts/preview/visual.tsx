import {
  Bookmark,
  Heart,
  Image,
  MessageCircle,
  MoreHorizontal,
  Share,
  Share2,
} from "lucide-react";

import { type PostPreviewProps, PreviewAvatar, PreviewCaption } from "./common";
import { MediaFile, PreviewMedia } from "./media";

export function PinterestPreview({ author, text, files }: PostPreviewProps) {
  return (
    <article
      aria-label="Pinterest post preview"
      className="mx-auto max-w-72 overflow-hidden rounded-3xl bg-white p-2 text-neutral-900 ring-1 ring-neutral-200 dark:bg-neutral-950 dark:text-neutral-100 dark:ring-neutral-800"
    >
      <div className="relative overflow-hidden rounded-2xl">
        {files[0] ? (
          <MediaFile file={files[0]} className="aspect-[2/3]" />
        ) : (
          <div className="flex aspect-[2/3] items-center justify-center bg-neutral-100 text-neutral-400 dark:bg-neutral-900">
            <Image size={32} strokeWidth={1.5} />
          </div>
        )}
        <span className="absolute top-3 right-3 rounded-full bg-[#e60023] px-3 py-1.5 text-xs font-semibold text-white">
          Save
        </span>
      </div>
      <div className="flex justify-end gap-3 px-1 pt-3 text-neutral-500">
        <Share size={16} />
        <MoreHorizontal size={16} />
      </div>
      {text && <PreviewCaption text={text} limit={100} className="px-1 py-1" />}
      <div className="flex items-center gap-2 px-1 py-2">
        <PreviewAvatar author={author} className="size-7" />
        <p className="truncate text-xs">{author.name}</p>
      </div>
    </article>
  );
}

export function TikTokPreview({ author, text, files }: PostPreviewProps) {
  return (
    <article
      aria-label="TikTok post preview"
      className="relative mx-auto aspect-[9/16] max-w-64 overflow-hidden rounded-2xl bg-black text-white"
    >
      {files[0] ? (
        <MediaFile
          file={files[0]}
          className="absolute inset-0 [&_video]:max-h-full"
        />
      ) : (
        <p className="grid h-full place-items-center text-xs text-neutral-400">
          Add a photo or video
        </p>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-2 bottom-24 flex flex-col items-center gap-4 drop-shadow"
      >
        <PreviewAvatar author={author} className="size-9 ring-2 ring-white" />
        <Heart size={24} fill="currentColor" />
        <MessageCircle size={24} fill="currentColor" />
        <Bookmark size={24} fill="currentColor" />
        <Share2 size={24} />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3 pr-14">
        <p className="truncate text-[13px] font-semibold">{author.name}</p>
        {text && <p className="mt-1 line-clamp-3 text-xs break-words">{text}</p>}
      </div>
    </article>
  );
}

export function TelegramPreview({ author, text, files }: PostPreviewProps) {
  return (
    <article
      aria-label="Telegram post preview"
      className="rounded-xl bg-[#dbe7f0] p-3 text-neutral-900 dark:bg-[#0e1621] dark:text-neutral-100"
    >
      <div className="overflow-hidden rounded-2xl rounded-bl-sm bg-white shadow-sm dark:bg-[#182533]">
        <p className="truncate px-3 pt-2 pb-1 text-[13px] font-semibold text-[#168acd]">
          {author.name}
        </p>
        <PreviewMedia files={files} platform="telegram" />
        {text && <PreviewCaption text={text} className="px-3 pt-2" />}
        {!text && !files.length && (
          <p className="px-3 text-xs text-neutral-400">Write a message…</p>
        )}
        <p className="px-3 pt-1 pb-2 text-right text-[10px] text-neutral-500">
          1 view · now
        </p>
      </div>
    </article>
  );
}
