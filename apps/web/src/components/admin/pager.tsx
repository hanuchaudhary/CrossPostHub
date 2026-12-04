import { Button } from "@/components/ui/button";

export function Pager({
  page,
  total,
  pageSize,
  noun,
  onChange,
}: {
  page: number;
  total: number;
  pageSize: number;
  noun: string;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="mt-4 flex items-center justify-between gap-3 pb-6">
      <p className="text-xs text-muted-foreground">
        {total} {total === 1 ? noun : `${noun}s`}
      </p>
      {(pages > 1 || page > 1) && (
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => onChange(page - 1)}
          >
            Previous
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            {page} / {pages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= pages}
            onClick={() => onChange(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
