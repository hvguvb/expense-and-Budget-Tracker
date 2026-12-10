import type { Account } from "./data";

export function transferCurrencies(accounts: Account[]) {
  const counts = new Map<string, number>();
  for (const account of accounts) {
    if (!account.isArchived)
      counts.set(account.currency, (counts.get(account.currency) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count >= 2)
    .map(([currency]) => currency);
}
