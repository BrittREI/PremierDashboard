import { useMemo } from "react";
import {
  DollarSign,
  TrendingUp,
  Target,
  Users,
  BarChart3,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { StatCard } from "@/components/StatCard";
import { StackedBarChart } from "@/components/charts/StackedBarChart";
import { useAllOpportunities, usePipelines } from "@/hooks/useGhlData";
import { usePnlRange, type PnlSummary } from "@/hooks/usePnlData";
import { formatCurrency, formatPercent, isInMonth } from "@/lib/utils";
import {
  buildStageMap,
  getCloseDate,
  getDealRevenue,
  getLeadChannel,
  isClosedWon,
  USERS as USER_MAP,
  type Opportunity,
} from "@/types/ghl";

const TEAM_PATTERNS = /contractor|virtual assistant/i;

function getYearRange(year: number) {
  return {
    start: new Date(year, 0, 1),
    end: new Date(year + 1, 0, 1),
  };
}

function getMonthRange(year: number, month: number) {
  return {
    start: new Date(year, month, 1),
    end: new Date(year, month + 1, 1),
  };
}

function monthOffsetFromJan(year: number): number {
  const now = new Date();
  return (year - now.getFullYear()) * 12 - now.getMonth();
}

export function YearToDate() {
  const year = new Date().getFullYear();
  const currentMonth = new Date().getMonth();

  const { leadManagement, allDeals, isLoading } = useAllOpportunities();
  const pipelinesQuery = usePipelines();

  const janOffset = monthOffsetFromJan(year);
  const monthCount = currentMonth + 1;
  const pnlQueries = usePnlRange(janOffset, monthCount);

  const stageMap = useMemo(
    () => buildStageMap(pipelinesQuery.data ?? []),
    [pipelinesQuery.data],
  );

  const { start: yearStart, end: yearEnd } = getYearRange(year);

  const ytdLeads = useMemo(
    () => leadManagement.filter((o) => isInMonth(o.createdAt, yearStart, yearEnd)),
    [leadManagement, yearStart, yearEnd],
  );

  const ytdClosedWon = useMemo(
    () =>
      allDeals.filter((o) => {
        if (!isClosedWon(o)) return false;
        const closeDate = getCloseDate(o);
        const dateStr = closeDate
          ? closeDate.toISOString()
          : o.lastStatusChangeAt || o.lastStageChangeAt;
        return isInMonth(dateStr, yearStart, yearEnd);
      }),
    [allDeals, yearStart, yearEnd],
  );

  const ytdRevenue = useMemo(
    () => ytdClosedWon.reduce((s, o) => s + getDealRevenue(o), 0),
    [ytdClosedWon],
  );

  const ytdExpenses = useMemo(() => {
    let total = 0;
    for (let i = 0; i < monthCount; i++) {
      const pnl = pnlQueries[i]?.data as PnlSummary | undefined;
      if (pnl) total += pnl.totalExpenses;
    }
    return total;
  }, [pnlQueries, monthCount]);

  const ytdPnlIncome = useMemo(() => {
    let total = 0;
    for (let i = 0; i < monthCount; i++) {
      const pnl = pnlQueries[i]?.data as PnlSummary | undefined;
      if (pnl) total += pnl.totalIncome;
    }
    return total;
  }, [pnlQueries, monthCount]);

  const avgDealSize = ytdClosedWon.length > 0 ? ytdRevenue / ytdClosedWon.length : 0;

  // Monthly breakdown chart data
  const monthlyData = useMemo(() => {
    const months: string[] = [];
    for (let m = 0; m <= currentMonth; m++) {
      months.push(
        new Date(year, m, 1).toLocaleDateString("en-US", {
          month: "short",
        }),
      );
    }

    return months.map((label, m) => {
      const { start, end } = getMonthRange(year, m);

      const monthLeads = leadManagement.filter((o) =>
        isInMonth(o.createdAt, start, end),
      );

      const monthWon = allDeals.filter((o) => {
        if (!isClosedWon(o)) return false;
        const closeDate = getCloseDate(o);
        const dateStr = closeDate
          ? closeDate.toISOString()
          : o.lastStatusChangeAt || o.lastStageChangeAt;
        return isInMonth(dateStr, start, end);
      });

      const revenue = monthWon.reduce((s, o) => s + getDealRevenue(o), 0);
      const pnl = pnlQueries[m]?.data as PnlSummary | undefined;
      const expenses = pnl?.totalExpenses ?? 0;

      return {
        label,
        Revenue: revenue,
        Expenses: expenses,
        "Net Profit": revenue - expenses,
        Leads: monthLeads.length,
        "Deals Closed": monthWon.length,
      };
    });
  }, [leadManagement, allDeals, pnlQueries, year, currentMonth]);

  // Lead source breakdown YTD
  const leadSources = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const lead of ytdLeads) {
      const ch = getLeadChannel(lead);
      counts[ch] = (counts[ch] ?? 0) + 1;
    }
    return Object.entries(counts)
      .map(([source, count]) => ({
        source,
        count,
        pct: ytdLeads.length > 0 ? (count / ytdLeads.length) * 100 : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [ytdLeads]);

  // Top closers YTD
  const topClosers = useMemo(() => {
    const byUser: Record<string, { count: number; revenue: number }> = {};
    for (const deal of ytdClosedWon) {
      const userId = deal.assignedTo ?? "unassigned";
      if (!byUser[userId]) byUser[userId] = { count: 0, revenue: 0 };
      byUser[userId].count++;
      byUser[userId].revenue += getDealRevenue(deal);
    }
    return Object.entries(byUser)
      .map(([userId, stats]) => ({
        name: USER_MAP[userId] ?? "Unassigned",
        ...stats,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [ytdClosedWon]);

  // Best month
  const bestMonth = useMemo(() => {
    if (monthlyData.length === 0) return null;
    return monthlyData.reduce((best, m) =>
      m.Revenue > best.Revenue ? m : best,
    );
  }, [monthlyData]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  const pnlLoading = pnlQueries.some((q) => q.isLoading);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Year-to-Date — {year}
        </h1>
        <p className="text-slate-500 mt-1">
          Jan – {new Date(year, currentMonth, 1).toLocaleDateString("en-US", { month: "long" })} performance summary
        </p>
      </div>

      {/* YTD KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="YTD Gross Revenue"
          value={formatCurrency(ytdRevenue)}
          subtitle={`${ytdClosedWon.length} deals closed`}
          icon={<DollarSign className="w-5 h-5" />}
          className="ring-2 ring-emerald-100"
        />
        <StatCard
          title="YTD Expenses"
          value={pnlLoading ? "Loading…" : formatCurrency(ytdExpenses)}
          subtitle="from QuickBooks P&L"
          icon={<TrendingUp className="w-5 h-5" />}
          className="ring-2 ring-red-100"
        />
        <StatCard
          title="YTD Net Profit"
          value={pnlLoading ? "Loading…" : formatCurrency(ytdRevenue - ytdExpenses)}
          subtitle={ytdRevenue > 0 ? `${formatPercent(((ytdRevenue - ytdExpenses) / ytdRevenue) * 100)} margin` : undefined}
          icon={<BarChart3 className="w-5 h-5" />}
          className={`ring-2 ${ytdRevenue - ytdExpenses >= 0 ? "ring-emerald-100" : "ring-red-100"}`}
        />
        <StatCard
          title="Avg Deal Size"
          value={ytdClosedWon.length > 0 ? formatCurrency(avgDealSize) : "—"}
          subtitle={`${ytdLeads.length} leads generated`}
          icon={<Target className="w-5 h-5" />}
          className="ring-2 ring-blue-100"
        />
      </div>

      {/* Monthly Revenue & Expenses Chart */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">
          Monthly Revenue vs Expenses
        </h3>
        {monthlyData.some((d) => d.Revenue > 0 || d.Expenses > 0) ? (
          <StackedBarChart
            data={monthlyData}
            xKey="label"
            bars={[
              { key: "Revenue", color: "#10b981", label: "Revenue" },
              { key: "Expenses", color: "#ef4444", label: "Expenses" },
            ]}
            isCurrency
            height={280}
          />
        ) : (
          <p className="text-sm text-slate-400 py-8 text-center">
            No data for {year}
          </p>
        )}
      </div>

      {/* Monthly Deals & Leads Chart */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">
          Monthly Deals Closed & Leads
        </h3>
        {monthlyData.some((d) => d.Leads > 0 || d["Deals Closed"] > 0) ? (
          <StackedBarChart
            data={monthlyData}
            xKey="label"
            bars={[
              { key: "Leads", color: "#8b5cf6", label: "New Leads" },
              { key: "Deals Closed", color: "#10b981", label: "Deals Closed" },
            ]}
            height={250}
          />
        ) : (
          <p className="text-sm text-slate-400 py-8 text-center">
            No data for {year}
          </p>
        )}
      </div>

      {/* Bottom row: Lead Sources + Top Closers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Lead Sources */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">
            Lead Sources — YTD
          </h3>
          {leadSources.length > 0 ? (
            <div className="space-y-3">
              {leadSources.map((s) => (
                <div key={s.source}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-slate-700">
                      {s.source}
                    </span>
                    <span className="text-sm text-slate-500">
                      {s.count} ({formatPercent(s.pct)})
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-500 rounded-full"
                      style={{ width: `${Math.min(s.pct, 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400 text-center py-4">No leads yet</p>
          )}
        </div>

        {/* Top Closers */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">
            Top Closers — YTD
          </h3>
          {topClosers.length > 0 ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 border-b border-slate-200">
                  <th className="text-left py-2 font-medium">Team Member</th>
                  <th className="text-right py-2 font-medium">Deals</th>
                  <th className="text-right py-2 font-medium">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {topClosers.map((c) => (
                  <tr key={c.name} className="border-b border-slate-100">
                    <td className="py-2.5 font-medium text-slate-700">
                      {c.name}
                    </td>
                    <td className="py-2.5 text-right text-slate-600">
                      {c.count}
                    </td>
                    <td className="py-2.5 text-right font-medium text-emerald-600">
                      {formatCurrency(c.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-400 text-center py-4">
              No closed deals yet
            </p>
          )}
        </div>
      </div>

      {/* Monthly breakdown table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100">
          <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Monthly Summary
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr className="text-slate-500 text-left">
                <th className="px-5 py-3 font-medium">Month</th>
                <th className="px-5 py-3 font-medium text-right">Leads</th>
                <th className="px-5 py-3 font-medium text-right">Deals</th>
                <th className="px-5 py-3 font-medium text-right">Revenue</th>
                <th className="px-5 py-3 font-medium text-right">Expenses</th>
                <th className="px-5 py-3 font-medium text-right">Net Profit</th>
              </tr>
            </thead>
            <tbody>
              {monthlyData.map((m) => (
                <tr
                  key={m.label}
                  className="border-t border-slate-100 hover:bg-slate-50"
                >
                  <td className="px-5 py-3 font-medium text-slate-900">
                    {m.label}
                  </td>
                  <td className="px-5 py-3 text-right text-slate-600">
                    {m.Leads}
                  </td>
                  <td className="px-5 py-3 text-right text-slate-600">
                    {m["Deals Closed"]}
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-emerald-600">
                    {m.Revenue > 0 ? formatCurrency(m.Revenue) : "—"}
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-red-500">
                    {m.Expenses > 0 ? formatCurrency(m.Expenses) : "—"}
                  </td>
                  <td className={`px-5 py-3 text-right font-medium ${m["Net Profit"] >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                    {m.Revenue > 0 || m.Expenses > 0
                      ? formatCurrency(m["Net Profit"])
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                <td className="px-5 py-3 text-slate-900">YTD Total</td>
                <td className="px-5 py-3 text-right text-slate-900">
                  {ytdLeads.length}
                </td>
                <td className="px-5 py-3 text-right text-slate-900">
                  {ytdClosedWon.length}
                </td>
                <td className="px-5 py-3 text-right text-emerald-600">
                  {formatCurrency(ytdRevenue)}
                </td>
                <td className="px-5 py-3 text-right text-red-500">
                  {formatCurrency(ytdExpenses)}
                </td>
                <td className={`px-5 py-3 text-right ${ytdRevenue - ytdExpenses >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                  {formatCurrency(ytdRevenue - ytdExpenses)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Best month callout */}
      {bestMonth && bestMonth.Revenue > 0 && (
        <div className="bg-gradient-to-r from-emerald-50 to-blue-50 rounded-xl border border-emerald-200 p-5">
          <div className="flex items-center gap-2 mb-1">
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
            <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">
              Best Month
            </span>
          </div>
          <p className="text-lg font-bold text-slate-900">
            {bestMonth.label} — {formatCurrency(bestMonth.Revenue)} revenue
            {bestMonth["Deals Closed"] > 0 && ` from ${bestMonth["Deals Closed"]} deal${bestMonth["Deals Closed"] !== 1 ? "s" : ""}`}
          </p>
        </div>
      )}
    </div>
  );
}
