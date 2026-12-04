export type BulkItem = {
  id: string;
  text: string;
  files: File[];
  wanted: string[];
  date?: string;
};
export type BulkRow = { caption: string; files: string[]; date?: string };

export function parseCsv(source: string): string[][] {
  const text = source.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') cell += text[++index];
      else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some((value) => value.trim()));
}

export function bulkRows(source: string): BulkRow[] {
  const [header, ...rows] = parseCsv(source);
  const names = header?.map((name) => name.trim().toLowerCase()) ?? [];
  const caption = names.indexOf("caption");
  if (caption < 0) throw new Error("The CSV needs a “caption” column.");
  const file = names.indexOf("file");
  const date = names.indexOf("date");
  return rows.map((cells) => ({
    caption: (cells[caption] ?? "").trim(),
    files: (cells[file] ?? "")
      .split(";")
      .map((name) => name.trim())
      .filter(Boolean),
    date: cells[date]?.trim() || undefined,
  }));
}

const inOrder = (wanted: string[], files: File[]) =>
  [...files].sort((a, b) => wanted.indexOf(a.name) - wanted.indexOf(b.name));

const sameFile = (a: File, b: File) =>
  a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

export const missingFiles = (item: BulkItem) =>
  item.wanted.filter((name) => !item.files.some((file) => file.name === name));

export function addFiles(
  items: readonly BulkItem[],
  files: readonly File[],
  newId: () => string
): BulkItem[] {
  const next = [...items];
  for (const file of files) {
    if (next.some((item) => item.files.some((other) => sameFile(other, file))))
      continue;
    const index = next.findIndex((item) =>
      missingFiles(item).includes(file.name)
    );
    if (index < 0)
      next.push({ id: newId(), text: "", files: [file], wanted: [] });
    else {
      const item = next[index]!;
      next[index] = {
        ...item,
        files: inOrder(item.wanted, [...item.files, file]),
      };
    }
  }
  return next;
}

export function addRows(
  items: readonly BulkItem[],
  rows: readonly BulkRow[],
  newId: () => string
): BulkItem[] {
  let loose = [...items];
  const added = rows.map((row) => {
    const files: File[] = [];
    loose = loose.flatMap((item) => {
      if (item.text || item.wanted.length) return [item];
      const rest = item.files.filter((file) => {
        const take =
          row.files.includes(file.name) &&
          !files.some((other) => other.name === file.name);
        if (take) files.push(file);
        return !take;
      });
      return rest.length ? [{ ...item, files: rest }] : [];
    });
    return {
      id: newId(),
      text: row.caption,
      files: inOrder(row.files, files),
      wanted: row.files,
      date: row.date,
    };
  });
  return [...added, ...loose];
}

export function bulkTimes(
  items: readonly Pick<BulkItem, "date">[],
  start: Date,
  gapMinutes: number
): (Date | null)[] {
  let slot = 0;
  return items.map((item) => {
    const time = item.date
      ? new Date(item.date.replace(" ", "T"))
      : new Date(start.getTime() + slot++ * gapMinutes * 60_000);
    return Number.isFinite(time.getTime()) ? time : null;
  });
}
