import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import type { Post } from "@/lib/types";

import { PostCollection } from "./post-group";

/** Everything planned or posted on one calendar day. */
export function CalendarDayDialog({
  day,
  groups,
  canSchedule,
  onSchedule,
  onOpenChange,
}: {
  day: Date | null;
  groups: Post[][];
  canSchedule: boolean;
  onSchedule: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={!!day} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 rounded-2xl p-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-medium">
            {day?.toLocaleDateString([], {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {groups.length
              ? `${groups.length} post${groups.length === 1 ? "" : "s"} on this day.`
              : "Nothing planned yet."}
          </DialogDescription>
        </DialogHeader>
        {groups.length > 0 && (
          <PostCollection
            groups={groups}
            className="-mx-1.5 max-h-[55vh] overflow-y-auto p-1"
          />
        )}
        {canSchedule && (
          <Button variant="primary" className="w-full" onClick={onSchedule}>
            <Icon name="plus" />
            Schedule a post
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
