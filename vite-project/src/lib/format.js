export function formatMoney(amountCents) {
  const amount = amountCents / 100;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatDate(dateString) {
  const date = new Date(dateString);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString("en-NG", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function formatCountdown(dateString, now = new Date()) {
  const targetTime = Date.parse(dateString);
  const currentTime = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(targetTime) || !Number.isFinite(currentTime)) {
    return "Date unavailable";
  }
  const diffInSeconds = Math.floor((targetTime - currentTime) / 1000);
  if (diffInSeconds <= 0) return "Event has started";

  const days = Math.floor(diffInSeconds / 86_400);
  const hours = Math.floor((diffInSeconds % 86_400) / 3_600);
  const minutes = Math.floor((diffInSeconds % 3_600) / 60);
  const seconds = diffInSeconds % 60;
  return `${days}d ${hours}h ${minutes}m ${seconds}s`;
}
