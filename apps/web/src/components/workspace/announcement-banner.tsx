import { useState } from "react";

import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { queries } from "@/lib/query";

const storageKey = "dismissed-announcement";

export function AnnouncementBanner() {
  const { data } = useQuery(queries.announcement());
  const [dismissed, setDismissed] = useState(() =>
    localStorage.getItem(storageKey)
  );
  if (!data || data.id === dismissed) return null;
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-3 border-b bg-secondary px-6 py-2 text-sm"
    >
      <p dir="auto" className="min-w-0 flex-1 text-center wrap-anywhere">
        {data.message}
      </p>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Dismiss announcement"
        onClick={() => {
          localStorage.setItem(storageKey, data.id);
          setDismissed(data.id);
        }}
      >
        <Icon name="close" size={14} />
      </Button>
    </div>
  );
}
