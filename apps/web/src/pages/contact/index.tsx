import { useState } from "react";

import { useMutation } from "@tanstack/react-query";

import { InfoLayout } from "@/components/info-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, sendContact } from "@/lib/api";

import { ContactLink } from "../legal/legal-section";

const empty = { name: "", email: "", message: "" };

export default function ContactPage() {
  return (
    <InfoLayout title="Let’s get in touch.">
      <p>
        For help with your account, billing or publishing, send a message below
        or email <ContactLink />. Include the platform involved and roughly when
        the problem happened, and we'll get back to you.
      </p>
      <ContactForm />
      <p>
        To ask for a copy of your data or to delete your account, email the
        same address from the email you sign in with.
      </p>
    </InfoLayout>
  );
}

function ContactForm() {
  const [form, setForm] = useState(empty);
  const send = useMutation({
    mutationFn: sendContact,
    onSuccess: () => setForm(empty),
  });
  const field = (key: keyof typeof empty) => ({
    value: form[key],
    required: true,
    "aria-label": key,
    onChange: (event: { target: { value: string } }) => {
      send.reset();
      setForm((current) => ({ ...current, [key]: event.target.value }));
    },
  });
  return (
    <form
      className="space-y-3 text-foreground"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate(form);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          {...field("name")}
          placeholder="Your name"
          autoComplete="name"
          maxLength={100}
        />
        <Input
          {...field("email")}
          type="email"
          placeholder="Your email"
          autoComplete="email"
          maxLength={200}
        />
      </div>
      <Textarea
        {...field("message")}
        dir="auto"
        placeholder="How can we help?"
        maxLength={2000}
        className="min-h-28"
      />
      <Button type="submit" disabled={send.isPending}>
        Send message
      </Button>
      {send.isSuccess && (
        <p role="status">Thanks, your message is with us.</p>
      )}
      {send.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(send.error)}
        </p>
      )}
    </form>
  );
}
