import { useMemo, useState, useCallback } from "react";
import {
  DollarSign,
  TrendingDown,
  Megaphone,
  Users,
  Target,
  XCircle,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { StatCard } from "@/components/StatCard";
import { StackedBarChart } from "@/components/charts/StackedBarChart";
import { useAllOpportunities, usePipelines } from "@/hooks/useGhlData";
import { usePnlData, usePnlRange } from "@/hooks/usePnlData";
import { formatCurrency, formatPercent, isInMonth } from "@/lib/utils";
import {
  buildStageMap,
  getCloseDate,
  getDealRevenue,
  isClosedWon,
  USERS as USER_MAP,
  type Opportunity,
} from "@/types/ghl";

const CLOSED_WON_PATTERN = /closed\s*won/i;
const CLOSED_LOST_PATTERN = /closed\s*lost/i;
const UNDER_CONTRACT_PATTERN = /under\s*contract/i;

function getMonthRange(offset: number) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  return { start, end };
}

function formatMonthLabel(offset: number): string {
  const { start } = getMonthRange(offset);
  return start.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function storageKey(monthOffset: number, field: string): string {
  const { start } = getMonthRange(monthOffset);
  const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
  return `ppp-ceo-${key}-${field}`;
}


function useCeoInput(monthOffset: number, field: string) {
  const key = storageKey(monthOffset, field);
  const [value, setValueState] = useState(() => {
    const stored = localStorage.getItem(key);
    return stored ? parseFloat(stored) : 0;
  });

  const setValue = useCallback(
    (v: number) => {
      setValueState(v);
      localStorage.setItem(key, String(v));
    },
    [key]
  );

  return [value, setValue] as const;
}

const TEAM_PATTERNS = /contractor|virtual assistant/i;

function getExpensesFromPnl(data: { totalExpenses: number; accounts: Array<{ name: string; total: number; isExpense: boolean }> } | undefined) {
  if (!data) return { total: 0, team: 0, operating: 0 };
  const expenseAccounts = data.accounts.filter((a) => a.isExpense);
  const team = Math.round(
    expenseAccounts
      .filter((a) => TEAM_PATTERNS.test(a.name))
      .reduce((sum, a) => sum + a.total, 0) * 100
  ) / 100;
  const operating = Math.round((data.totalExpenses - team) * 100) / 100;
  return { total: data.totalExpenses, team, operating };
}

export function CeoDashboard() {
  const [monthOffset, setMonthOffset] = useState(0);
  const [showExpenseBreakdown, setShowExpenseBreakdown] = useState(false);
  const { leadManagement, acquisitions, disposition, allDeals, isLoading } =
    useAllOpportunities();
  const pipelinesQuery = usePipelines();
  const pnlQuery = usePnlData(monthOffset);
  const trendPnl = usePnlRange(monthOffset - 5, 6);

  const stageMap = useMemo(
    () => buildStageMap(pipelinesQuery.data ?? []),
    [pipelinesQuery.data]
  );

  const { start: monthStart, end: monthEnd } = getMonthRange(monthOffset);

  const [adSpendOverride, setAdSpendOverride] = useCeoInput(monthOffset, "adSpend");
  const [teamPaymentOverride, setTeamPaymentOverride] = useCeoInput(
    monthOffset,
    "teamPayment"
  );

  const pnlBreakdown = getExpensesFromPnl(pnlQuery.data);
  const pnlExpenses = pnlBreakdown.total;
  const pnlAccounts = pnlQuery.data?.accounts?.filter((a) => a.isExpense) ?? [];
  const hasPnl = pnlQuery.isSuccess && pnlExpenses > 0;
  const pnlTeamPayment = pnlBreakdown.team;
  const pnlNonTeamExpenses = pnlBreakdown.operating;

  const adSpend = hasPnl && adSpendOverride === 0 ? pnlNonTeamExpenses : adSpendOverride;
  const teamPayment = hasPnl && teamPaymentOverride === 0 ? pnlTeamPayment : teamPaymentOverride;
  const setAdSpend = setAdSpendOverride;
  const setTeamPayment = setTeamPaymentOverride;

  const kpis = useMemo(() => {
    // Leads for the month (Lead Management created this month)
    const leadsThisMonth = leadManagement.filter((o) =>
      isInMonth(o.createdAt, monthStart, monthEnd)
    );

    // Closed Won this month (Disposition + Archives — use Close Date field)
    const closedWonThisMonth = allDeals.filter((o) => {
      if (!isClosedWon(o)) return false;
      const closeDate = getCloseDate(o);
      const dateStr = closeDate
        ? closeDate.toISOString()
        : o.lastStatusChangeAt || o.lastStageChangeAt;
      return isInMonth(dateStr, monthStart, monthEnd);
    });
    const grossRevenue = closedWonThisMonth.reduce(
      (sum, o) => sum + getDealRevenue(o),
      0
    );

    // Net revenue
    const netRevenue = grossRevenue - adSpend - teamPayment;

    // Cost per lead
    const costPerLead =
      leadsThisMonth.length > 0 ? adSpend / leadsThisMonth.length : 0;

    // Contract to close fallout: deals that were Under Contract but ended up Closed Lost this month
    const contractsUnderContract = acquisitions.filter((o) => {
      const name = stageMap[o.pipelineStageId] ?? "";
      return (
        UNDER_CONTRACT_PATTERN.test(name) ||
        o.status === "won" ||
        CLOSED_LOST_PATTERN.test(name)
      );
    });
    const falloutThisMonth = disposition.filter((o) => {
      const name = stageMap[o.pipelineStageId] ?? "";
      const isLost = CLOSED_LOST_PATTERN.test(name) || o.status === "lost";
      if (!isLost) return false;
      return isInMonth(
        o.lastStatusChangeAt || o.lastStageChangeAt,
        monthStart,
        monthEnd
      );
    });
    const totalContractDecisions =
      closedWonThisMonth.length + falloutThisMonth.length;
    const falloutRate =
      totalContractDecisions > 0
        ? (falloutThisMonth.length / totalContractDecisions) * 100
        : 0;

    return {
      leads: leadsThisMonth.length,
      grossRevenue,
      netRevenue,
      costPerLead,
      closedWon: closedWonThisMonth.length,
      fallout: falloutThisMonth.length,
      falloutRate,
      closedWonDeals: closedWonThisMonth,
      falloutDeals: falloutThisMonth,
    };
  }, [
    leadManagement,
    acquisitions,
    disposition,
    allDeals,
    stageMap,
    monthStart,
    monthEnd,
    adSpend,
    teamPayment,
  ]);

  // Monthly revenue trend (last 6 months)
  const monthlyTrend = useMemo(() => {
    const data: Array<{ label: string; Revenue: number; "Net Revenue": number }> = [];
    for (let i = -5; i <= 0; i++) {
      const idx = i + 5;
      const adjOffset = monthOffset + i;
      const { start, end } = getMonthRange(adjOffset);
      const label = start.toLocaleDateString("en-US", {
        month: "short",
        year: "2-digit",
      });
      const monthWon = allDeals.filter((o) => {
        if (!isClosedWon(o)) return false;
        const closeDate = getCloseDate(o);
        const dateStr = closeDate
          ? closeDate.toISOString()
          : o.lastStatusChangeAt || o.lastStageChangeAt;
        return isInMonth(dateStr, start, end);
      });
      const rev = monthWon.reduce((s, o) => s + getDealRevenue(o), 0);

      const pnlData = trendPnl[idx]?.data;
      const pnlExp = getExpensesFromPnl(pnlData);
      const hasPnlForMonth = trendPnl[idx]?.isSuccess && pnlExp.total > 0;

      const spendKey = storageKey(adjOffset, "adSpend");
      const payKey = storageKey(adjOffset, "teamPayment");
      const manualSpend = parseFloat(localStorage.getItem(spendKey) ?? "0");
      const manualPay = parseFloat(localStorage.getItem(payKey) ?? "0");

      const spend = hasPnlForMonth && manualSpend === 0 ? pnlExp.operating : manualSpend;
      const pay = hasPnlForMonth && manualPay === 0 ? pnlExp.team : manualPay;

      data.push({ label, Revenue: rev, "Net Revenue": rev - spend - pay });
    }
    return data;
  }, [allDeals, stageMap, monthOffset, trendPnl]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">CEO Dashboard</h1>
          <p className="text-slate-500 mt-1">
            Financial KPIs — {formatMonthLabel(monthOffset)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMonthOffset((o) => o - 1)}
            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => setMonthOffset(0)}
            className="px-3 py-2 text-sm font-medium rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            This Month
          </button>
          <button
            onClick={() => setMonthOffset((o) => Math.min(o + 1, 0))}
            disabled={monthOffset >= 0}
            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors disabled:opacity-30"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Expenses — P&L from QuickBooks + manual overrides */}
      <div className="bg-slate-50 rounded-xl border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Monthly Expenses
            </h3>
            {hasPnl && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-medium">
                <BookOpen className="w-3 h-3" />
                QuickBooks
              </span>
            )}
            {pnlQuery.isLoading && (
              <RefreshCw className="w-3.5 h-3.5 text-slate-400 animate-spin" />
            )}
            {pnlQuery.isError && (
              <span className="text-[10px] text-amber-600">P&L unavailable — using manual</span>
            )}
            {hasPnl && (pnlQuery.data?.pendingTransactions ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-medium">
                {pnlQuery.data!.pendingTransactions} uncategorized
              </span>
            )}
          </div>
          {hasPnl && (
            <button
              onClick={() => setShowExpenseBreakdown(!showExpenseBreakdown)}
              className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
            >
              {showExpenseBreakdown ? "Hide" : "Show"} breakdown
              {showExpenseBreakdown ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Operating Expenses
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">
                $
              </span>
              <input
                type="number"
                value={adSpend || ""}
                onChange={(e) => setAdSpend(parseFloat(e.target.value) || 0)}
                placeholder={hasPnl ? String(pnlNonTeamExpenses) : "0"}
                className="w-full pl-7 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {hasPnl && adSpendOverride === 0 && (
              <p className="text-[10px] text-emerald-600 mt-1">Auto-filled from P&L (excl. contractors)</p>
            )}
            {hasPnl && adSpendOverride > 0 && (
              <button
                onClick={() => setAdSpendOverride(0)}
                className="text-[10px] text-blue-600 hover:text-blue-700 mt-1"
              >
                Reset to P&L value ({formatCurrency(pnlNonTeamExpenses)})
              </button>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Payment to Team
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">
                $
              </span>
              <input
                type="number"
                value={teamPayment || ""}
                onChange={(e) => setTeamPayment(parseFloat(e.target.value) || 0)}
                placeholder={hasPnl ? String(pnlTeamPayment) : "0"}
                className="w-full pl-7 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {hasPnl && teamPaymentOverride === 0 && pnlTeamPayment > 0 && (
              <p className="text-[10px] text-emerald-600 mt-1">1099 Contractors + VA from P&L</p>
            )}
            {hasPnl && teamPaymentOverride > 0 && pnlTeamPayment > 0 && (
              <button
                onClick={() => setTeamPaymentOverride(0)}
                className="text-[10px] text-blue-600 hover:text-blue-700 mt-1"
              >
                Reset to P&L value ({formatCurrency(pnlTeamPayment)})
              </button>
            )}
          </div>
          {hasPnl && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                P&L Net Income
              </label>
              <p className={`text-lg font-bold mt-1 ${(pnlQuery.data?.netIncome ?? 0) >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                {formatCurrency(pnlQuery.data?.netIncome ?? 0)}
              </p>
              <p className="text-[10px] text-slate-400">
                {formatCurrency(pnlQuery.data?.totalIncome ?? 0)} income
              </p>
            </div>
          )}
        </div>
        {showExpenseBreakdown && hasPnl && (
          <div className="mt-4 border-t border-slate-200 pt-3 space-y-4">
            {/* Income accounts */}
            {(pnlQuery.data?.accounts?.filter((a) => a.isIncome) ?? []).length > 0 && (
              <>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Income</p>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-200">
                      <th className="text-left py-1.5 font-medium">Account</th>
                      <th className="text-right py-1.5 font-medium">Txns</th>
                      <th className="text-right py-1.5 font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(pnlQuery.data?.accounts?.filter((a) => a.isIncome) ?? []).map((acct) => (
                      <tr key={acct.name} className="border-b border-slate-100">
                        <td className="py-1.5 text-slate-700">{acct.name}</td>
                        <td className="py-1.5 text-right text-slate-500">{acct.count}</td>
                        <td className="py-1.5 text-right font-medium text-emerald-600">
                          {formatCurrency(acct.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-300">
                      <td className="py-1.5 font-semibold text-slate-900">Total Income</td>
                      <td />
                      <td className="py-1.5 text-right font-semibold text-emerald-600">
                        {formatCurrency(pnlQuery.data?.totalIncome ?? 0)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </>
            )}
            {/* Expense accounts */}
            {pnlAccounts.length > 0 && (
              <>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Expenses</p>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-200">
                      <th className="text-left py-1.5 font-medium">Account</th>
                      <th className="text-right py-1.5 font-medium">Txns</th>
                      <th className="text-right py-1.5 font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pnlAccounts.map((acct) => (
                      <tr key={acct.name} className="border-b border-slate-100">
                        <td className="py-1.5 text-slate-700">{acct.name}</td>
                        <td className="py-1.5 text-right text-slate-500">{acct.count}</td>
                        <td className="py-1.5 text-right font-medium text-red-600">
                          {formatCurrency(acct.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-300">
                      <td className="py-1.5 font-semibold text-slate-900">Total Expenses</td>
                      <td />
                      <td className="py-1.5 text-right font-semibold text-red-600">
                        {formatCurrency(pnlExpenses)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </>
            )}
          </div>
        )}
      </div>

      {/* Bold KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <StatCard
          title="Gross Revenue"
          value={formatCurrency(kpis.grossRevenue)}
          subtitle={`${kpis.closedWon} deals closed`}
          icon={<DollarSign className="w-5 h-5" />}
          className="ring-2 ring-emerald-100"
        />
        <StatCard
          title="Net Revenue"
          value={formatCurrency(kpis.netRevenue)}
          subtitle="after spend & team payment"
          icon={<TrendingDown className="w-5 h-5" />}
          className={`ring-2 ${kpis.netRevenue >= 0 ? "ring-emerald-100" : "ring-red-100"}`}
        />
        <StatCard
          title="Ad Spend"
          value={formatCurrency(adSpend)}
          subtitle="marketing this month"
          icon={<Megaphone className="w-5 h-5" />}
          className="ring-2 ring-blue-100"
        />
      </div>

      {/* Secondary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <Users className="w-4 h-4 text-purple-500" />
            <p className="text-xs font-medium text-slate-500">Team Payment</p>
          </div>
          <p className="text-xl font-bold text-slate-900">
            {formatCurrency(teamPayment)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <Target className="w-4 h-4 text-blue-500" />
            <p className="text-xs font-medium text-slate-500">Cost per Lead</p>
          </div>
          <p className="text-xl font-bold text-slate-900">
            {kpis.leads > 0 && adSpend > 0
              ? formatCurrency(kpis.costPerLead)
              : "—"}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            {kpis.leads} leads this month
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <XCircle className="w-4 h-4 text-red-500" />
            <p className="text-xs font-medium text-slate-500">
              Fallout (Lost After Contract)
            </p>
          </div>
          <p className="text-xl font-bold text-slate-900">{kpis.fallout}</p>
          <p className="text-xs text-slate-400 mt-0.5">deals cancelled/lost</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <TrendingDown className="w-4 h-4 text-amber-500" />
            <p className="text-xs font-medium text-slate-500">Fallout Rate</p>
          </div>
          <p className="text-xl font-bold text-slate-900">
            {kpis.fallout > 0 || kpis.closedWon > 0
              ? formatPercent(kpis.falloutRate)
              : "—"}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            {kpis.fallout} lost of {kpis.closedWon + kpis.fallout} decided
          </p>
        </div>
      </div>

      {/* Revenue trend chart */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">
          6-Month Revenue Trend
        </h3>
        {monthlyTrend.some((d) => d.Revenue > 0) ? (
          <StackedBarChart
            data={monthlyTrend}
            xKey="label"
            bars={[
              { key: "Revenue", color: "#10b981", label: "Gross Revenue" },
              { key: "Net Revenue", color: "#3b82f6", label: "Net Revenue" },
            ]}
            isCurrency
            height={250}
          />
        ) : (
          <p className="text-sm text-slate-400 py-8 text-center">
            No revenue data for this period
          </p>
        )}
      </div>

      {/* Fallout deals table */}
      {kpis.falloutDeals.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-100">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Deals Lost / Cancelled — {formatMonthLabel(monthOffset)} (
              {kpis.falloutDeals.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr className="text-slate-500 text-left">
                  <th className="px-5 py-3 font-medium">Property</th>
                  <th className="px-5 py-3 font-medium">Contact</th>
                  <th className="px-5 py-3 font-medium text-right">Value</th>
                  <th className="px-5 py-3 font-medium">Assigned To</th>
                </tr>
              </thead>
              <tbody>
                {kpis.falloutDeals.map((d) => (
                  <tr
                    key={d.id}
                    className="border-t border-slate-100 hover:bg-slate-50"
                  >
                    <td className="px-5 py-3 font-medium text-slate-900 max-w-[250px] truncate">
                      {d.name || "—"}
                    </td>
                    <td className="px-5 py-3 text-slate-600">
                      {d.contact?.name || "—"}
                    </td>
                    <td className="px-5 py-3 text-right font-medium text-red-500">
                      {getDealRevenue(d) > 0
                        ? formatCurrency(getDealRevenue(d))
                        : "—"}
                    </td>
                    <td className="px-5 py-3 text-slate-600">
                      {d.assignedTo
                        ? USER_MAP[d.assignedTo] ?? "Unknown"
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
