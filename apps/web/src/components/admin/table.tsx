import type { ReactNode } from "react";
import { Link } from "react-router";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import {
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  Table,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { platformName } from "./platform-name";

export function DataTable({
  columns,
  children,
}: {
  columns: { label: string; end?: boolean; hidden?: boolean }[];
  children: ReactNode;
}) {
  return (
    <Table className="text-sm [&_td]:py-3">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {columns.map((column) => (
            <TableHead
              key={column.label}
              className={cn(
                "text-xs font-normal text-muted-foreground",
                column.end && "text-right"
              )}
            >
              <span className={cn(column.hidden && "sr-only")}>
                {column.label}
              </span>
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  );
}

export function Person({
  name,
  note,
  image,
  to,
  children,
}: {
  name: string;
  note?: string;
  image: string | null;
  to?: string;
  children?: ReactNode;
}) {
  const body = (
    <>
      <Avatar size="lg">
        <AvatarImage src={image || undefined} referrerPolicy="no-referrer" />
        <AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          <span dir="auto" className="max-w-56 truncate font-medium">
            {name}
          </span>
          {children}
        </span>
        {note && (
          <span className="block max-w-64 truncate text-xs text-muted-foreground">
            {note}
          </span>
        )}
      </span>
    </>
  );
  return to ? (
    <Link
      to={to}
      className="flex w-fit items-center gap-3 rounded-md outline-none hover:[&_.font-medium]:underline focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      {body}
    </Link>
  ) : (
    <span className="flex items-center gap-3">{body}</span>
  );
}

export function Platform({
  provider,
  label = false,
}: {
  provider: string | null;
  label?: boolean;
}) {
  const name = platformName(provider);
  return (
    <span className="inline-flex items-center gap-2" title={name}>
      <Icon
        name={provider === "x" ? "twitter" : ((provider ?? "link") as "link")}
        size={18}
      />
      <span className={cn(!label && "sr-only")}>{name}</span>
    </span>
  );
}

export function RowMenu({
  label,
  disabled,
  children,
}: {
  label: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={label}
        disabled={disabled}
      >
        <Icon name="more" size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-36">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function EmptyRows({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}
