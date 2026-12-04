import { useRef, useState } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";

import type { PostingSlot } from "@repo/shared/slots";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { TimeList } from "@/components/ui/date-time-picker";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { errorMessage, saveSlots } from "@/lib/api";
import { queries, queryClient, queryKeys } from "@/lib/query";
import { toast } from "@/lib/toast";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_SLOTS = 50;

const atMinute = (minute: number) => new Date(2000, 0, 1, 0, minute);
const clock = (minute: number) =>
  new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(atMinute(minute));
const TIMES = Array.from({ length: 96 }, (_, index) => atMinute(index * 15));
const byTime = (a: PostingSlot, b: PostingSlot) =>
  a.weekday - b.weekday || a.minute - b.minute;

export function PostingTimes() {
  const slots = useQuery(queries.slots());
  const [edited, setEdited] = useState<PostingSlot[] | null>(null);
  const list = edited ?? slots.data ?? [];
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const save = useMutation({
    mutationFn: saveSlots,
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.slots, saved);
      setEdited(null);
      toast.success("Posting times saved");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function add(weekday: number, time: Date) {
    const minute = time.getHours() * 60 + time.getMinutes();
    if (list.some((slot) => slot.weekday === weekday && slot.minute === minute))
      return;
    setEdited([...list, { weekday, minute, timeZone: zone }].sort(byTime));
  }

  return (
    <section aria-labelledby="posting-times-heading" className="space-y-4">
      <div className="flex items-center gap-4">
        <span className="grid size-11 place-items-center rounded-xl bg-secondary">
          <Icon name="clock" />
        </span>
        <div>
          <h2 id="posting-times-heading" className="font-medium">
            Posting times
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            “Add to queue” schedules each post into the next free time.
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[36rem] grid-cols-7 border-t border-l">
          {DAYS.map((day, weekday) => (
            <div
              key={day}
              className="flex min-h-40 flex-col gap-1 border-r border-b p-1.5"
            >
              <span className="text-center text-xs text-muted-foreground">
                {day}
              </span>
              <ul className="space-y-1">
                {list
                  .filter((slot) => slot.weekday === weekday)
                  .map((slot) => (
                    <li
                      key={slot.minute}
                      title={
                        slot.timeZone !== zone ? slot.timeZone : undefined
                      }
                      className="group flex items-center justify-between gap-0.5 rounded-md bg-background py-0.5 pr-0.5 pl-1.5 text-[11px] whitespace-nowrap tabular-nums ring-1 ring-border"
                    >
                      {clock(slot.minute)}
                      {slot.timeZone !== zone && "*"}
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${day} ${clock(slot.minute)}`}
                        className="size-4"
                        onClick={() =>
                          setEdited(list.filter((item) => item !== slot))
                        }
                      >
                        <Icon name="close" size={8} />
                      </Button>
                    </li>
                  ))}
              </ul>
              <AddTime
                day={day}
                disabled={slots.isPending || list.length >= MAX_SLOTS}
                onPick={(time) => add(weekday, time)}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {slots.isPending
            ? "Loading…"
            : list.some((slot) => slot.timeZone !== zone)
              ? "* Saved in another time zone. Hover to see it."
              : `Times are in ${zone}.`}
        </p>
        <Button
          variant="primary"
          size="sm"
          disabled={!edited || save.isPending}
          onClick={() => edited && save.mutate(edited)}
        >
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </section>
  );
}

function AddTime({
  day,
  disabled,
  onPick,
}: {
  day: string;
  disabled: boolean;
  onPick: (time: Date) => void;
}) {
  const [open, setOpen] = useState(false);
  const morning = useRef<HTMLButtonElement>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label={`Add a time on ${day}`}
            className="mt-auto self-center"
          />
        }
      >
        <Icon name="plus" size={14} />
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" initialFocus={morning}>
        <TimeList
          times={TIMES}
          active={TIMES[36]}
          activeRef={morning}
          empty=""
          onPick={(time) => {
            onPick(time);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
