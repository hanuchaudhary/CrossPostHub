import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function MessageForm({
  label,
  action,
  pending,
  onSubmit,
}: {
  label: string;
  action: string;
  pending: boolean;
  onSubmit: (message: string, clear: () => void) => void;
}) {
  const [message, setMessage] = useState("");
  return (
    <form
      className="space-y-2 p-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(message.trim(), () => setMessage(""));
      }}
    >
      <Textarea
        dir="auto"
        aria-label={label}
        placeholder={label}
        value={message}
        maxLength={500}
        onChange={(event) => setMessage(event.target.value)}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground tabular-nums">
          {message.length}/500
        </span>
        <Button type="submit" size="sm" disabled={pending || !message.trim()}>
          {action}
        </Button>
      </div>
    </form>
  );
}
