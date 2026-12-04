export const date = (value: string) =>
  new Date(value).toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const money = (amount: number | null, currency: string | null) =>
  amount === null
    ? "—"
    : new Intl.NumberFormat([], {
        style: "currency",
        currency: currency || "USD",
      }).format(amount / 100);
