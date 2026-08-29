import { useMemo, useState } from "react";
import {
  Target,
  Send,
  XCircle,
  FileText,
  Percent,
  UserCheck,
  Trophy,
  DollarSign,
  TrendingUp,
  Clock,
  Layers,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Filter,
  X,
} from "lucide-react";
import { StatCard } from "@/components/StatCard";
import { useAllOpportunities, usePipelines } from "@/hooks/useGhlData";
import { formatCurrency, formatPercent } from "@/lib/utils";
import {
  buildStageMap,
  getDealRevenue,
  getContractDate,
  getCloseDate,
  getLeadChannel,
  isClosedWon,
  USERS,
  type Opportunity,
} from "@/types/ghl";

type LeadSource = "All" | "DIY" | "REMail" | "PPL" | "ReadyMode" | "Other";
type ExpandedCard = "leads" | "offers" | "contracts" | "closed" | null;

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

function getWeekRange(offset: number) {
  const now = new Date();
  const day = now.getDay();
  const diffToMonday = day === 0 ? 6 : day - 1;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday + offset * 7);
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 7);
  return { start: monday, end: sunday };
}

function isInRange(dateStr: string, start: Date, end: Date): boolean {
  const d = new Date(dateStr);
  return d >= start && d < end;
}

function isInMonth(dateStr: string, start: Date, end: Date): boolean {
  const d = new Date(dateStr);
  return d >= start && d < end;
}

const STAGE_PATTERNS = {
  offerSent: /offer\s*sent/i,
  underContract: /under\s*contract/i,
  notQualified: /not\s*qualified/i,
  dnc: /^dnc$/i,
  assigned: /^assigned$/i,
  setToClose: /set\s*to\s*close/i,
  closedWon: /closed\s*won/i,
  closedLost: /closed\s*lost/i,
  newLead: /new\s*(lead|deal)/i,
  working: /^working$/i,
};

function getContractSignedDate(opp: Opportunity, stageMap: Record<string, string>): string {
  const stageName = stageMap[opp.pipelineStageId] ?? "";
  if (opp.status === "won") return opp.lastStatusChangeAt;
  if (STAGE_PATTERNS.underContract.test(stageName)) return opp.lastStageChangeAt;
  return opp.lastStageChangeAt || opp.lastStatusChangeAt;
}

function matchStage(
  opp: Opportunity,
  stageMap: Record<string, string>,
  pattern: RegExp
): boolean {
  const name = stageMap[opp.pipelineStageId] ?? "";
  return pattern.test(name);
}

function stagePosition(
  opp: Opportunity,
  stageMap: Record<string, string>,
  pipelineStages: Array<{ id: string; name: string; position: number }>
): number {
  const stage = pipelineStages.find((s) => s.id === opp.pipelineStageId);
  return stage?.position ?? -1;
}

function matchesSource(opp: Opportunity, source: LeadSource): boolean {
  if (source === "All") return true;
  return getLeadChannel(opp) === source;
}

const SOURCE_OPTIONS: LeadSource[] = ["All", "DIY", "REMail", "PPL", "ReadyMode", "Other"];

const SOURCE_COLORS: Record<LeadSource, string> = {
  All: "bg-slate-100 text-slate-700",
  DIY: "bg-blue-100 text-blue-700",
  REMail: "bg-purple-100 text-purple-700",
  PPL: "bg-amber-100 text-amber-700",
  ReadyMode: "bg-orange-100 text-orange-700",
  Other: "bg-slate-100 text-slate-600",
};

function SourceBadge({ opp }: { opp: Opportunity }) {
  const ch = getLeadChannel(opp);
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${SOURCE_COLORS[ch]}`}>
      {ch}
    </span>
  );
}

interface MonthKpis {
  label: string;
  shortLabel: string;
  leads: number;
  offers: number;
  contracts: number;
  closedWon: number;
  revenue: number;
  disqualified: number;
  leadToContract: number;
  offersToContract: number;
  dealsAssigned: number;
}

function computeMonthKpis(
  offset: number,
  leadManagement: Opportunity[],
  acquisitions: Opportunity[],
  disposition: Opportunity[],
  stageMap: Record<string, string>,
  acqStages: Array<{ id: string; name: string; position: number }>,
  dispoStages: Array<{ id: string; name: string; position: number }>,
  sourceFilter: LeadSource,
): MonthKpis {
  const { start, end } = getMonthRange(offset);
  const label = start.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const shortLabel = start.toLocaleDateString("en-US", { month: "short" });

  const leads = leadManagement
    .filter((o) => isInMonth(o.createdAt, start, end))
    .filter((o) => matchesSource(o, sourceFilter)).length;

  const offerSentPos =
    acqStages.find((s) => STAGE_PATTERNS.offerSent.test(s.name))?.position ?? 2;
  const offers = acquisitions
    .filter((o) => {
      const pos = stagePosition(o, stageMap, acqStages);
      if (pos < offerSentPos) return false;
      return isInMonth(o.lastStageChangeAt, start, end) || isInMonth(o.createdAt, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter)).length;

  const contracts = acquisitions
    .filter((o) => {
      const isContract = matchStage(o, stageMap, STAGE_PATTERNS.underContract) || o.status === "won";
      if (!isContract) return false;
      return isInMonth(o.lastStageChangeAt, start, end) || isInMonth(o.lastStatusChangeAt, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter)).length;

  const closedWonDeals = disposition
    .filter((o) => {
      if (!isClosedWon(o)) return false;
      const closeDate = getCloseDate(o);
      const dateStr = closeDate ? closeDate.toISOString() : o.lastStatusChangeAt || o.lastStageChangeAt;
      return isInMonth(dateStr, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter));

  const revenue = closedWonDeals.reduce((sum, o) => sum + getDealRevenue(o), 0);

  const disqualifiedLm = leadManagement.filter((o) => {
    const isDisq = matchStage(o, stageMap, STAGE_PATTERNS.notQualified) || matchStage(o, stageMap, STAGE_PATTERNS.dnc);
    if (!isDisq || !matchesSource(o, sourceFilter)) return false;
    return isInMonth(o.lastStageChangeAt, start, end) || isInMonth(o.createdAt, start, end);
  });
  const disqualifiedAcq = acquisitions.filter((o) => {
    const isDisq = matchStage(o, stageMap, STAGE_PATTERNS.notQualified) || matchStage(o, stageMap, STAGE_PATTERNS.dnc) || matchStage(o, stageMap, STAGE_PATTERNS.closedLost);
    if (!isDisq || !matchesSource(o, sourceFilter)) return false;
    return isInMonth(o.lastStageChangeAt, start, end) || isInMonth(o.lastStatusChangeAt, start, end);
  });
  const disqualified = disqualifiedLm.length + disqualifiedAcq.length;

  const assigned = disposition
    .filter((o) => {
      const isMatch = matchStage(o, stageMap, STAGE_PATTERNS.assigned) || matchStage(o, stageMap, STAGE_PATTERNS.setToClose);
      if (!isMatch) return false;
      return isInMonth(o.lastStageChangeAt, start, end) || isInMonth(o.createdAt, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter)).length;

  return {
    label,
    shortLabel,
    leads,
    offers,
    contracts,
    closedWon: closedWonDeals.length,
    revenue,
    disqualified,
    leadToContract: leads > 0 ? (contracts / leads) * 100 : 0,
    offersToContract: contracts > 0 ? offers / contracts : 0,
    dealsAssigned: assigned,
  };
}

interface WeekKpis {
  label: string;
  shortLabel: string;
  leads: number;
  offers: number;
  contracts: number;
  closedWon: number;
  revenue: number;
  disqualified: number;
  dealsAssigned: number;
}

function computeWeekKpis(
  offset: number,
  leadManagement: Opportunity[],
  acquisitions: Opportunity[],
  disposition: Opportunity[],
  stageMap: Record<string, string>,
  acqStages: Array<{ id: string; name: string; position: number }>,
  sourceFilter: LeadSource,
): WeekKpis {
  const { start, end } = getWeekRange(offset);
  const label = `${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${new Date(end.getTime() - 1).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  const shortLabel = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  const leads = leadManagement
    .filter((o) => isInRange(o.createdAt, start, end))
    .filter((o) => matchesSource(o, sourceFilter)).length;

  const offerSentPos =
    acqStages.find((s) => STAGE_PATTERNS.offerSent.test(s.name))?.position ?? 2;
  const offers = acquisitions
    .filter((o) => {
      const pos = stagePosition(o, stageMap, acqStages);
      if (pos < offerSentPos) return false;
      return isInRange(o.lastStageChangeAt, start, end) || isInRange(o.createdAt, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter)).length;

  const contracts = acquisitions
    .filter((o) => {
      const isContract = matchStage(o, stageMap, STAGE_PATTERNS.underContract) || o.status === "won";
      if (!isContract) return false;
      return isInRange(o.lastStageChangeAt, start, end) || isInRange(o.lastStatusChangeAt, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter)).length;

  const closedWonDeals = disposition
    .filter((o) => {
      if (!isClosedWon(o)) return false;
      const closeDate = getCloseDate(o);
      const dateStr = closeDate ? closeDate.toISOString() : o.lastStatusChangeAt || o.lastStageChangeAt;
      return isInRange(dateStr, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter));
  const revenue = closedWonDeals.reduce((sum, o) => sum + getDealRevenue(o), 0);

  const disqualifiedLm = leadManagement.filter((o) => {
    const isDisq = matchStage(o, stageMap, STAGE_PATTERNS.notQualified) || matchStage(o, stageMap, STAGE_PATTERNS.dnc);
    if (!isDisq || !matchesSource(o, sourceFilter)) return false;
    return isInRange(o.lastStageChangeAt, start, end) || isInRange(o.createdAt, start, end);
  });
  const disqualifiedAcq = acquisitions.filter((o) => {
    const isDisq = matchStage(o, stageMap, STAGE_PATTERNS.notQualified) || matchStage(o, stageMap, STAGE_PATTERNS.dnc) || matchStage(o, stageMap, STAGE_PATTERNS.closedLost);
    if (!isDisq || !matchesSource(o, sourceFilter)) return false;
    return isInRange(o.lastStageChangeAt, start, end) || isInRange(o.lastStatusChangeAt, start, end);
  });

  const assigned = disposition
    .filter((o) => {
      const isMatch = matchStage(o, stageMap, STAGE_PATTERNS.assigned) || matchStage(o, stageMap, STAGE_PATTERNS.setToClose);
      if (!isMatch) return false;
      return isInRange(o.lastStageChangeAt, start, end) || isInRange(o.createdAt, start, end);
    })
    .filter((o) => matchesSource(o, sourceFilter)).length;

  return {
    label,
    shortLabel,
    leads,
    offers,
    contracts,
    closedWon: closedWonDeals.length,
    revenue,
    disqualified: disqualifiedLm.length + disqualifiedAcq.length,
    dealsAssigned: assigned,
  };
}

export function TeamDashboard() {
  const [monthOffset, setMonthOffset] = useState(0);
  const [sourceFilter, setSourceFilter] = useState<LeadSource>("All");
  const [expanded, setExpanded] = useState<ExpandedCard>(null);
  const { leadManagement, acquisitions, disposition, allDeals, isLoading } =
    useAllOpportunities();
  const pipelinesQuery = usePipelines();

  const stageMap = useMemo(
    () => buildStageMap(pipelinesQuery.data ?? []),
    [pipelinesQuery.data]
  );

  const acqPipeline = useMemo(
    () => pipelinesQuery.data?.find((p) => p.name === "Acquisitions"),
    [pipelinesQuery.data]
  );

  const { start: monthStart, end: monthEnd } = getMonthRange(monthOffset);

  const kpis = useMemo(() => {
    // 1. Leads for the month (Lead Management pipeline, created this month)
    const leadsThisMonth = leadManagement
      .filter((o) => isInMonth(o.createdAt, monthStart, monthEnd))
      .filter((o) => matchesSource(o, sourceFilter));

    // 2. Offers made (Acquisitions opps that reached Offer Sent or beyond this month)
    const acqStages = acqPipeline?.stages ?? [];
    const offerSentPos =
      acqStages.find((s) => STAGE_PATTERNS.offerSent.test(s.name))?.position ??
      2;
    const offersThisMonth = acquisitions
      .filter((o) => {
        const pos = stagePosition(o, stageMap, acqStages);
        if (pos < offerSentPos) return false;
        return (
          isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
          isInMonth(o.createdAt, monthStart, monthEnd)
        );
      })
      .filter((o) => matchesSource(o, sourceFilter));

    // 3. Disqualified leads (Lead Management + Acquisitions: Not Qualified, DNC, Closed Lost)
    const disqualifiedThisMonth = [
      ...leadManagement.filter((o) => {
        const isDisq =
          matchStage(o, stageMap, STAGE_PATTERNS.notQualified) ||
          matchStage(o, stageMap, STAGE_PATTERNS.dnc);
        if (!isDisq) return false;
        if (!matchesSource(o, sourceFilter)) return false;
        return (
          isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
          isInMonth(o.createdAt, monthStart, monthEnd)
        );
      }),
      ...acquisitions.filter((o) => {
        const isDisq =
          matchStage(o, stageMap, STAGE_PATTERNS.notQualified) ||
          matchStage(o, stageMap, STAGE_PATTERNS.dnc) ||
          matchStage(o, stageMap, STAGE_PATTERNS.closedLost);
        if (!isDisq) return false;
        if (!matchesSource(o, sourceFilter)) return false;
        return (
          isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
          isInMonth(o.lastStatusChangeAt, monthStart, monthEnd)
        );
      }),
    ];

    // 4. Contracts for the month (Acquisitions Under Contract this month)
    const contractsThisMonth = acquisitions
      .filter((o) => {
        const isContract =
          matchStage(o, stageMap, STAGE_PATTERNS.underContract) ||
          o.status === "won";
        if (!isContract) return false;
        return (
          isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
          isInMonth(o.lastStatusChangeAt, monthStart, monthEnd)
        );
      })
      .filter((o) => matchesSource(o, sourceFilter));

    // 5. Offers to contract ratio
    const offersToContract =
      contractsThisMonth.length > 0
        ? offersThisMonth.length / contractsThisMonth.length
        : 0;

    // 6. Deals assigned (Disposition: Assigned OR Set to Close only)
    const dealsAssignedThisMonth = disposition
      .filter((o) => {
        const isMatch =
          matchStage(o, stageMap, STAGE_PATTERNS.assigned) ||
          matchStage(o, stageMap, STAGE_PATTERNS.setToClose);
        if (!isMatch) return false;
        return (
          isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
          isInMonth(o.createdAt, monthStart, monthEnd)
        );
      })
      .filter((o) => matchesSource(o, sourceFilter));

    // 7. Deals closed & value (Disposition + Archives — real revenue, use Close Date field)
    const closedWonThisMonth = allDeals
      .filter((o) => {
        if (!isClosedWon(o)) return false;
        const closeDate = getCloseDate(o);
        const dateStr = closeDate
          ? closeDate.toISOString()
          : o.lastStatusChangeAt || o.lastStageChangeAt;
        return isInMonth(dateStr, monthStart, monthEnd);
      })
      .filter((o) => matchesSource(o, sourceFilter));
    const closedWonValue = closedWonThisMonth.reduce(
      (sum, o) => sum + getDealRevenue(o),
      0
    );

    // 8. Average assignment fee per closed deal
    const avgAssignmentFee = closedWonThisMonth.length
      ? closedWonValue / closedWonThisMonth.length
      : 0;

    // 9. Lead to contract conversion rate
    const leadToContract =
      leadsThisMonth.length > 0
        ? (contractsThisMonth.length / leadsThisMonth.length) * 100
        : 0;

    // 10. Avg days to close once under contract
    const daysUnderContract: number[] = [];
    for (const o of closedWonThisMonth) {
      const contractDate = getContractDate(o);
      const closeDate =
        getCloseDate(o) || new Date(o.lastStatusChangeAt || o.updatedAt);
      if (contractDate && closeDate) {
        const days = Math.round(
          (closeDate.getTime() - contractDate.getTime()) / (1000 * 60 * 60 * 24)
        );
        if (days >= 0 && days < 365) daysUnderContract.push(days);
      }
    }
    const avgDaysUnderContract = daysUnderContract.length
      ? Math.round(
          daysUnderContract.reduce((a, b) => a + b, 0) /
            daysUnderContract.length
        )
      : null;

    // 11. Avg days from lead entry (Lead Management) to close (Disposition)
    const daysFromEntry: number[] = [];
    for (const o of closedWonThisMonth) {
      const closeDate =
        getCloseDate(o) || new Date(o.lastStatusChangeAt || o.updatedAt);
      const lead = leadManagement.find((l) => l.contactId === o.contactId);
      const entryDate = lead ? new Date(lead.createdAt) : null;
      if (closeDate && entryDate) {
        const days = Math.round(
          (closeDate.getTime() - entryDate.getTime()) / (1000 * 60 * 60 * 24)
        );
        if (days >= 0 && days < 730) daysFromEntry.push(days);
      }
    }
    const avgDaysFromEntry = daysFromEntry.length
      ? Math.round(
          daysFromEntry.reduce((a, b) => a + b, 0) / daysFromEntry.length
        )
      : null;

    // 12. Total contracts in pipeline (all Under Contract, excluding lost/abandoned)
    const totalContractsInPipeline = acquisitions.filter(
      (o) =>
        matchStage(o, stageMap, STAGE_PATTERNS.underContract) &&
        o.status !== "lost" &&
        o.status !== "abandoned"
    ).length;

    return {
      leads: leadsThisMonth.length,
      leadsDeals: leadsThisMonth,
      offers: offersThisMonth.length,
      offersDeals: offersThisMonth,
      disqualified: disqualifiedThisMonth.length,
      contracts: contractsThisMonth.length,
      contractDeals: contractsThisMonth,
      offersToContract,
      dealsAssigned: dealsAssignedThisMonth.length,
      closedWon: closedWonThisMonth.length,
      closedWonValue,
      avgAssignmentFee,
      leadToContract,
      avgDaysUnderContract,
      avgDaysFromEntry,
      totalContractsInPipeline,
      closedWonDeals: closedWonThisMonth,
    };
  }, [
    leadManagement,
    acquisitions,
    disposition,
    allDeals,
    stageMap,
    acqPipeline,
    pipelinesQuery.data,
    monthStart,
    monthEnd,
    sourceFilter,
  ]);

  const dispoStages = useMemo(
    () => pipelinesQuery.data?.find((p) => p.name === "Disposition")?.stages ?? [],
    [pipelinesQuery.data]
  );

  const monthlyTrend = useMemo(() => {
    const months: MonthKpis[] = [];
    for (let i = -2; i <= 0; i++) {
      const adj = monthOffset + i;
      months.push(
        computeMonthKpis(
          adj,
          leadManagement,
          acquisitions,
          allDeals,
          stageMap,
          acqPipeline?.stages ?? [],
          dispoStages,
          sourceFilter,
        )
      );
    }
    return months;
  }, [leadManagement, acquisitions, allDeals, stageMap, acqPipeline, dispoStages, monthOffset, sourceFilter]);

  const weeklyTrend = useMemo(() => {
    const weeks: WeekKpis[] = [];
    for (let i = -3; i <= 0; i++) {
      weeks.push(
        computeWeekKpis(
          i,
          leadManagement,
          acquisitions,
          allDeals,
          stageMap,
          acqPipeline?.stages ?? [],
          sourceFilter,
        )
      );
    }
    return weeks;
  }, [leadManagement, acquisitions, allDeals, stageMap, acqPipeline, sourceFilter]);

  const toggleCard = (card: ExpandedCard) =>
    setExpanded((prev) => (prev === card ? null : card));

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header with source filter + month navigation */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Team Dashboard</h1>
          <p className="text-slate-500 mt-1">
            Monthly KPIs — {formatMonthLabel(monthOffset)}
          </p>
        </div>
        <div className="flex items-center gap-4">
          {/* Source filter pills */}
          <div className="flex items-center gap-1">
            <Filter className="w-4 h-4 text-slate-400" />
            {SOURCE_OPTIONS.map((src) => (
              <button
                key={src}
                onClick={() => setSourceFilter(src)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  sourceFilter === src
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {src}
              </button>
            ))}
          </div>
          {/* Month navigation */}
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
      </div>

      {/* Bold KPIs — clickable primary metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <button onClick={() => toggleCard("leads")} className="text-left">
          <StatCard
            title="Leads"
            value={kpis.leads}
            subtitle="new leads this month"
            icon={<Target className="w-5 h-5" />}
            className={`ring-2 ring-blue-100 cursor-pointer hover:ring-blue-300 transition-all ${expanded === "leads" ? "ring-blue-400" : ""}`}
          />
        </button>
        <button onClick={() => toggleCard("offers")} className="text-left">
          <StatCard
            title="Offers Made"
            value={kpis.offers}
            subtitle="offers sent this month"
            icon={<Send className="w-5 h-5" />}
            className={`ring-2 ring-blue-100 cursor-pointer hover:ring-blue-300 transition-all ${expanded === "offers" ? "ring-blue-400" : ""}`}
          />
        </button>
        <button onClick={() => toggleCard("contracts")} className="text-left">
          <StatCard
            title="Contracts"
            value={kpis.contracts}
            subtitle="under contract this month"
            icon={<FileText className="w-5 h-5" />}
            className={`ring-2 ring-blue-100 cursor-pointer hover:ring-blue-300 transition-all ${expanded === "contracts" ? "ring-blue-400" : ""}`}
          />
        </button>
        <button onClick={() => toggleCard("closed")} className="text-left">
          <StatCard
            title="Deals Closed"
            value={`${kpis.closedWon} · ${formatCurrency(kpis.closedWonValue)}`}
            subtitle="closed won & profit"
            icon={<Trophy className="w-5 h-5" />}
            className={`ring-2 ring-emerald-100 cursor-pointer hover:ring-emerald-300 transition-all ${expanded === "closed" ? "ring-emerald-400" : ""}`}
          />
        </button>
      </div>

      {/* Expanded detail table for clicked KPI */}
      {expanded && (
        <ExpandedDetail
          type={expanded}
          kpis={kpis}
          stageMap={stageMap}
          monthLabel={formatMonthLabel(monthOffset)}
          onClose={() => setExpanded(null)}
        />
      )}

      {/* Secondary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
        <MetricBox
          label="Disqualified Leads"
          value={String(kpis.disqualified)}
          icon={<XCircle className="w-4 h-4 text-red-500" />}
        />
        <MetricBox
          label="Offers : Contract Ratio"
          value={
            kpis.contracts > 0
              ? `${kpis.offersToContract.toFixed(1)} : 1`
              : "—"
          }
          icon={<Percent className="w-4 h-4 text-amber-500" />}
        />
        <MetricBox
          label="Deals Assigned"
          value={String(kpis.dealsAssigned)}
          sublabel="buyer in place"
          icon={<UserCheck className="w-4 h-4 text-purple-500" />}
        />
        <MetricBox
          label="Avg Assignment Fee"
          value={
            kpis.closedWon > 0 ? formatCurrency(kpis.avgAssignmentFee) : "—"
          }
          sublabel="per closed deal"
          icon={<DollarSign className="w-4 h-4 text-emerald-500" />}
        />
        <MetricBox
          label="Lead → Contract"
          value={kpis.leads > 0 ? formatPercent(kpis.leadToContract) : "—"}
          sublabel="conversion rate"
          icon={<TrendingUp className="w-4 h-4 text-blue-500" />}
        />
        <MetricBox
          label="Avg Days to Close"
          value={
            kpis.avgDaysUnderContract !== null
              ? `${kpis.avgDaysUnderContract}d`
              : "—"
          }
          sublabel="once under contract"
          icon={<Clock className="w-4 h-4 text-orange-500" />}
        />
        <MetricBox
          label="Avg Days Lead → Close"
          value={
            kpis.avgDaysFromEntry !== null ? `${kpis.avgDaysFromEntry}d` : "—"
          }
          sublabel="from lead entry"
          icon={<Clock className="w-4 h-4 text-slate-500" />}
        />
        <MetricBox
          label="Contracts in Pipeline"
          value={String(kpis.totalContractsInPipeline)}
          sublabel="total active"
          icon={<Layers className="w-4 h-4 text-indigo-500" />}
        />
      </div>

      {/* WoW Trend Table */}
      <WowTrendTable weeks={weeklyTrend} />

      {/* MoM Trend Table */}
      <MomTrendTable months={monthlyTrend} />
    </div>
  );
}

function DeltaCell({ current, previous }: { current: number; previous: number }) {
  if (previous === 0) return <span className="text-slate-400">—</span>;
  const pct = ((current - previous) / previous) * 100;
  const isUp = pct > 0;
  const isFlat = Math.abs(pct) < 0.5;
  return (
    <div>
      <span className="font-semibold text-slate-900">{current}</span>
      {!isFlat && (
        <span className={`text-xs ml-1 ${isUp ? "text-emerald-600" : "text-red-500"}`}>
          {isUp ? "↑" : "↓"}{Math.abs(pct).toFixed(0)}%
        </span>
      )}
    </div>
  );
}

function WowTrendTable({ weeks }: { weeks: WeekKpis[] }) {
  const rows: Array<{ label: string; key: keyof WeekKpis; format?: "currency" }> = [
    { label: "Leads", key: "leads" },
    { label: "Offers Made", key: "offers" },
    { label: "Contracts", key: "contracts" },
    { label: "Deals Closed", key: "closedWon" },
    { label: "Revenue", key: "revenue", format: "currency" },
    { label: "Disqualified", key: "disqualified" },
    { label: "Deals Assigned", key: "dealsAssigned" },
  ];

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-slate-100">
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          Week-over-Week Trend
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm table-fixed">
          <colgroup>
            <col style={{ width: "20%" }} />
            {weeks.map((w) => (
              <col key={w.label} style={{ width: `${80 / weeks.length}%` }} />
            ))}
          </colgroup>
          <thead className="bg-slate-50">
            <tr>
              <th className="px-5 py-3 text-left font-medium text-slate-500 sticky left-0 bg-slate-50">Metric</th>
              {weeks.map((w) => (
                <th key={w.label} className="px-4 py-3 text-center font-medium text-slate-500">
                  {w.shortLabel}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-5 py-3 font-medium text-slate-700 sticky left-0 bg-white whitespace-nowrap">
                  {row.label}
                </td>
                {weeks.map((w, i) => {
                  const val = w[row.key] as number;
                  const prev = i > 0 ? (weeks[i - 1][row.key] as number) : null;
                  const hasDelta = prev !== null && prev > 0;
                  const deltaPct = hasDelta ? ((val - prev) / prev) * 100 : 0;
                  const deltaUp = deltaPct > 0;
                  const deltaFlat = Math.abs(deltaPct) < 0.5;

                  const valueStr = row.format === "currency" ? formatCurrency(val) : String(val);

                  return (
                    <td key={w.label} className="px-4 py-3 text-center">
                      <span className="font-semibold text-slate-900">{valueStr}</span>
                      {hasDelta && !deltaFlat && (
                        <div className={`text-xs ${deltaUp ? "text-emerald-600" : "text-red-500"}`}>
                          {deltaUp ? "↑" : "↓"}{Math.abs(deltaPct).toFixed(0)}%
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MomTrendTable({ months }: { months: MonthKpis[] }) {
  const rows: Array<{ label: string; key: keyof MonthKpis; format?: "currency" | "percent" | "ratio" }> = [
    { label: "Leads", key: "leads" },
    { label: "Offers Made", key: "offers" },
    { label: "Contracts", key: "contracts" },
    { label: "Deals Closed", key: "closedWon" },
    { label: "Revenue", key: "revenue", format: "currency" },
    { label: "Disqualified", key: "disqualified" },
    { label: "Deals Assigned", key: "dealsAssigned" },
    { label: "Lead → Contract", key: "leadToContract", format: "percent" },
    { label: "Offers : Contract", key: "offersToContract", format: "ratio" },
  ];

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-slate-100">
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          Month-over-Month Trend
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm table-fixed">
          <colgroup>
            <col style={{ width: "25%" }} />
            {months.map((m) => (
              <col key={m.label} style={{ width: `${75 / months.length}%` }} />
            ))}
          </colgroup>
          <thead className="bg-slate-50">
            <tr>
              <th className="px-5 py-3 text-left font-medium text-slate-500 sticky left-0 bg-slate-50">Metric</th>
              {months.map((m) => (
                <th key={m.label} className="px-4 py-3 text-center font-medium text-slate-500">
                  {m.shortLabel}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-5 py-3 font-medium text-slate-700 sticky left-0 bg-white whitespace-nowrap">
                  {row.label}
                </td>
                {months.map((m, i) => {
                  const val = m[row.key] as number;
                  const prev = i > 0 ? (months[i - 1][row.key] as number) : null;
                  const hasDelta = prev !== null && prev > 0;
                  const deltaPct = hasDelta ? ((val - prev) / prev) * 100 : 0;
                  const deltaUp = deltaPct > 0;
                  const deltaFlat = Math.abs(deltaPct) < 0.5;

                  let valueStr: string;
                  if (row.format === "currency") valueStr = formatCurrency(val);
                  else if (row.format === "percent") valueStr = val > 0 ? formatPercent(val) : "—";
                  else if (row.format === "ratio") valueStr = val > 0 ? `${val.toFixed(1)}:1` : "—";
                  else valueStr = String(val);

                  return (
                    <td key={m.label} className="px-4 py-3 text-center">
                      <span className="font-semibold text-slate-900">{valueStr}</span>
                      {hasDelta && !deltaFlat && (
                        <div className={`text-xs ${deltaUp ? "text-emerald-600" : "text-red-500"}`}>
                          {deltaUp ? "↑" : "↓"}{Math.abs(deltaPct).toFixed(0)}%
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ExpandedDetail({
  type,
  kpis,
  stageMap,
  monthLabel,
  onClose,
}: {
  type: ExpandedCard;
  kpis: {
    leadsDeals: Opportunity[];
    offersDeals: Opportunity[];
    contractDeals: Opportunity[];
    closedWonDeals: Opportunity[];
  };
  stageMap: Record<string, string>;
  monthLabel: string;
  onClose: () => void;
}) {
  const config = {
    leads: { title: "Leads", deals: kpis.leadsDeals },
    offers: { title: "Offers Made", deals: kpis.offersDeals },
    contracts: { title: "Contracts", deals: kpis.contractDeals },
    closed: { title: "Deals Closed", deals: kpis.closedWonDeals },
  }[type!];

  if (!config) return null;

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-slate-100 flex items-center justify-between">
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          {config.title} — {monthLabel} ({config.deals.length})
        </h3>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-slate-100 transition-colors"
        >
          <X className="w-4 h-4 text-slate-400" />
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="text-slate-500 text-left">
              <th className="px-5 py-3 font-medium">Property / Name</th>
              <th className="px-5 py-3 font-medium">Contact</th>
              <th className="px-5 py-3 font-medium">Stage</th>
              <th className="px-5 py-3 font-medium">Source</th>
              <th className="px-5 py-3 font-medium">Assigned To</th>
              {type === "contracts" && (
                <th className="px-5 py-3 font-medium">Contract Signed</th>
              )}
              {type === "closed" && (
                <th className="px-5 py-3 font-medium text-right">Profit</th>
              )}
              <th className="px-5 py-3 font-medium">Date</th>
            </tr>
          </thead>
          <tbody>
            {config.deals.map((d) => (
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
                <td className="px-5 py-3 text-slate-600">
                  {stageMap[d.pipelineStageId] ?? "—"}
                </td>
                <td className="px-5 py-3">
                  <SourceBadge opp={d} />
                </td>
                <td className="px-5 py-3 text-slate-600">
                  {d.assignedTo ? USERS[d.assignedTo] ?? "Unknown" : "—"}
                </td>
                {type === "contracts" && (
                  <td className="px-5 py-3 text-slate-600">
                    {new Date(getContractSignedDate(d, stageMap)).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </td>
                )}
                {type === "closed" && (
                  <td className="px-5 py-3 text-right font-medium text-emerald-600">
                    {getDealRevenue(d) > 0
                      ? formatCurrency(getDealRevenue(d))
                      : "—"}
                  </td>
                )}
                <td className="px-5 py-3 text-slate-600">
                  {new Date(d.createdAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </td>
              </tr>
            ))}
            {config.deals.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-5 py-8 text-center text-slate-400"
                >
                  No records for this period
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MetricBox({
  label,
  value,
  sublabel,
  icon,
}: {
  label: string;
  value: string;
  sublabel?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-2">
        {icon}
        <p className="text-xs font-medium text-slate-500">{label}</p>
      </div>
      <p className="text-xl font-bold text-slate-900">{value}</p>
      {sublabel && <p className="text-xs text-slate-400 mt-0.5">{sublabel}</p>}
    </div>
  );
}
