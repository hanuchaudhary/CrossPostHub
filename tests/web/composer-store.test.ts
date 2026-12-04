import { beforeEach, expect, test } from "bun:test";

import {
  contentFor,
  useComposerStore,
} from "../../apps/web/src/lib/composer-store";

const store = () => useComposerStore.getState();
const photo = new File(["photo"], "photo.jpg", { type: "image/jpeg" });
beforeEach(() => store().reset());

test("shared caption and media carry to every platform, even after switching back and forth", () => {
  store().setCustomized(true);
  store().setCustomized(false);
  store().edit({ text: "Hello", files: [photo] });
  store().setCustomized(true);
  for (const platform of ["twitter", "linkedin", "bluesky"] as const)
    expect(contentFor(store(), platform)).toEqual({
      text: "Hello",
      files: [photo],
    });
});

test("a platform edit overrides only the field that was changed", () => {
  store().edit({ text: "Hello" });
  store().setCustomized(true);
  store().edit({ text: "Short" }, "twitter");
  store().edit({ text: "Hello again", files: [photo] });
  expect(contentFor(store(), "twitter")).toEqual({
    text: "Short",
    files: [photo],
  });
  expect(contentFor(store(), "linkedin").text).toBe("Hello again");
});

test("reset clears the last post", () => {
  store().edit({ text: "Old" });
  store().toggle("a");
  store().reset({ whenMode: "schedule" });
  expect(store().shared).toEqual({ text: "", files: [] });
  expect(store().selected.size).toBe(0);
  expect(store().picked).toBe(false);
  expect(store().whenMode).toBe("schedule");
});
