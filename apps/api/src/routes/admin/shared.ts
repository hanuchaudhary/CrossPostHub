import { z } from "zod";

export const PAGE_SIZE = 25;

export const pageQuery = z.coerce.number().int().positive().default(1);

export const searchQuery = z.string().trim().max(100).optional();

export const matchingUser = (search: string) => ({
  OR: [{ name: { contains: search } }, { email: { contains: search } }],
});

export const owner = {
  select: { id: true, name: true, email: true, image: true },
} as const;
