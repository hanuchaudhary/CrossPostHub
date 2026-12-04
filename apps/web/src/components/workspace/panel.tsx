import type { ReactNode } from "react";

export function Panel({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 rounded-2xl bg-popover p-1 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary px-4 py-3 shadow ring-2 ring-muted">
        <div>
          <h2 id={id} className="text-sm font-medium">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      <div className="p-2">{children}</div>
    </section>
  );
}
