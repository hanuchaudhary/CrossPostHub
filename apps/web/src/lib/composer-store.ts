import { create } from "zustand";

import type { Platform } from "./types";

export type Content = { text: string; files: File[] };
export type Overrides = Partial<Record<Platform, Partial<Content>>>;
export type WhenMode = "now" | "schedule" | "queue";

type ComposerState = {
  selected: Set<string>;
  picked: boolean;
  shared: Content;
  variants: Overrides;
  customized: boolean;
  preview: Platform;
  whenMode: WhenMode;
  when: string;
};

type ComposerStore = ComposerState & {
  reset: (initial?: Partial<ComposerState>) => void;
  select: (ids: Set<string>) => void;
  toggle: (id: string) => void;
  edit: (patch: Partial<Content>, platform?: Platform) => void;
  setCustomized: (customized: boolean) => void;
  setPreview: (preview: Platform) => void;
  setWhenMode: (whenMode: WhenMode) => void;
  setWhen: (when: string) => void;
};

const initialState = (): ComposerState => ({
  selected: new Set(),
  picked: false,
  shared: { text: "", files: [] },
  variants: {},
  customized: false,
  preview: "linkedin",
  whenMode: "now",
  when: "",
});

export const contentFor = (
  state: Pick<ComposerState, "shared" | "variants" | "customized">,
  platform: Platform
): Content =>
  state.customized
    ? { ...state.shared, ...state.variants[platform] }
    : state.shared;

export const useComposerStore = create<ComposerStore>()((set) => ({
  ...initialState(),
  reset: (initial) => set({ ...initialState(), ...initial }),
  select: (selected) => set({ selected }),
  toggle: (id) =>
    set((state) => {
      const selected = new Set(state.selected);
      if (!selected.delete(id)) selected.add(id);
      return { selected, picked: true };
    }),
  edit: (patch, platform) =>
    set((state) =>
      platform
        ? {
            variants: {
              ...state.variants,
              [platform]: { ...state.variants[platform], ...patch },
            },
          }
        : { shared: { ...state.shared, ...patch } }
    ),
  setCustomized: (customized) => set({ customized }),
  setPreview: (preview) => set({ preview }),
  setWhenMode: (whenMode) => set({ whenMode }),
  setWhen: (when) => set({ when }),
}));
