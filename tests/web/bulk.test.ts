import { expect, test } from "bun:test";

import {
  addFiles,
  addRows,
  bulkRows,
  bulkTimes,
  missingFiles,
  parseCsv,
} from "../../apps/web/src/lib/bulk";

const file = (name: string) =>
  new File([name], name, { type: "image/jpeg", lastModified: 1 });
const ids = () => {
  let next = 0;
  return () => `item-${next++}`;
};

test("CSV keeps quoted commas, quotes and line breaks", () => {
  expect(
    parseCsv('﻿caption,file\r\n"Hi, ""there""\nfriend",a.jpg\r\n\r\n')
  ).toEqual([
    ["caption", "file"],
    ['Hi, "there"\nfriend', "a.jpg"],
  ]);
});

test("CSV rows need a caption column and split several files", () => {
  expect(() => bulkRows("text\nHello")).toThrow("caption");
  expect(
    bulkRows("Date,Caption,File\n2026-12-10 09:00,Hello,a.jpg; b.jpg\n,Bye,")
  ).toEqual([
    { caption: "Hello", files: ["a.jpg", "b.jpg"], date: "2026-12-10 09:00" },
    { caption: "Bye", files: [], date: undefined },
  ]);
});

test("media and CSV match by file name in either order", () => {
  const rows = bulkRows("caption,file\nPair,a.jpg;b.jpg");
  const mediaFirst = addRows(
    addFiles([], [file("b.jpg"), file("c.jpg"), file("a.jpg")], ids()),
    rows,
    () => "row"
  );
  const csvFirst = addFiles(
    addRows([], rows, () => "row"),
    [file("b.jpg"), file("c.jpg"), file("a.jpg")],
    ids()
  );
  for (const items of [mediaFirst, csvFirst]) {
    expect(
      items.map((item) => [item.text, item.files.map((f) => f.name)])
    ).toEqual([
      ["Pair", ["a.jpg", "b.jpg"]],
      ["", ["c.jpg"]],
    ]);
    expect(missingFiles(items[0]!)).toEqual([]);
  }
});

test("each dropped file is one post and the same file is not added twice", () => {
  const once = addFiles([], [file("a.jpg"), file("b.jpg")], ids());
  expect(addFiles(once, [file("a.jpg")], ids())).toHaveLength(2);
});

test("posts are spread by the gap, and CSV dates do not use up a slot", () => {
  const start = new Date("2026-12-10T09:00:00");
  const times = bulkTimes(
    [{}, { date: "2026-12-20 18:30" }, {}, { date: "soon" }],
    start,
    180
  );
  expect(times[0]).toEqual(start);
  expect(times[1]).toEqual(new Date("2026-12-20T18:30:00"));
  expect(times[2]).toEqual(new Date("2026-12-10T12:00:00"));
  expect(times[3]).toBeNull();
});
