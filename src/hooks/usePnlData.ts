import { useQuery, useQueries } from "@tanstack/react-query";

const BOOKKEEPING_API = "https://ppp-bookkeeping.vercel.app/api/pnl-summary";

export interface PnlAccount {
  name: string;
  type: string;
  total: number;
  count: number;
  isIncome: boolean;
  isExpense: boolean;
}

export interface PnlSummary {
  month: string;
  totalIncome: number;
  totalExpenses: number;
  netIncome: number;
  accounts: PnlAccount[];
  pendingTransactions: number;
}

function toMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthKeyFromOffset(monthOffset: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  return toMonthKey(d.getFullYear(), d.getMonth() + 1);
}

async function fetchPnl(monthKey: string): Promise<PnlSummary> {
  const res = await fetch(`${BOOKKEEPING_API}?month=${monthKey}`);
  if (!res.ok) throw new Error(`P&L fetch failed: ${res.status}`);
  return res.json();
}

export function usePnlData(monthOffset: number) {
  const monthKey = monthKeyFromOffset(monthOffset);

  return useQuery<PnlSummary>({
    queryKey: ["pnl-summary", monthKey],
    queryFn: () => fetchPnl(monthKey),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
}

export function usePnlRange(baseOffset: number, count: number) {
  const offsets = Array.from({ length: count }, (_, i) => baseOffset + i);

  return useQueries({
    queries: offsets.map((offset) => {
      const monthKey = monthKeyFromOffset(offset);
      return {
        queryKey: ["pnl-summary", monthKey],
        queryFn: () => fetchPnl(monthKey),
        staleTime: 5 * 60 * 1000,
        retry: 1,
      };
    }),
  });
}
