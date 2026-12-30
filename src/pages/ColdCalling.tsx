import { useCallback, useMemo, useRef, useState } from "react";
import {
  Phone,
  Target,
  Send,
  FileText,
  Trophy,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  BarChart3,
  X,
  Upload,
  PhoneCall,
  PhoneOff,
  Clock,
  Users,
  Zap,
  List,
} from "lucide-react";
import { StatCard } from "@/components/StatCard";
import { useAllOpportunities, usePipelines } from "@/hooks/useGhlData";
import { formatCurrency, formatPercent, isInMonth } from "@/lib/utils";
import {
  buildStageMap,
  getDealRevenue,
  isClosedWon,
  USERS,
  type Opportunity,
} from "@/types/ghl";
import {
  parseReadymodeCSV,
  computeMetrics,
  saveReadymodeData,
  loadReadymodeData,
  clearReadymodeData,
  type ReadymodeData,
  type ReadymodeMetrics,
  type ListMetrics,
} from "@/lib/readymode-parser";

type ExpandedCard = "leads" | "offers" | "contracts" | "closed" | null;

function isReadymodeLead(opp: Opportunity): boolean {
  const src = (opp.source ?? "").toLowerCase();
  if (src.includes("readymode")) return true;
  const tags = opp.contact?.tags ?? [];
  return tags.some((t) => /readymode/i.test(t));
}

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
  const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - diffToMonday + offset * 7
  );
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 7);
  return { start: monday, end: sunday };
}


function isInRange(dateStr: string, start: Date, end: Date): boolean {
  const d = new Date(dateStr);
  return d >= start && d < end;
}

const STAGE_PATTERNS = {
  offerSent: /offer\s*sent/i,
  underContract: /under\s*contract/i,
  notQualified: /not\s*qualified/i,
  dnc: /^dnc$/i,
  closedLost: /closed\s*lost/i,
};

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
  _stageMap: Record<string, string>,
  pipelineStages: Array<{ id: string; name: string; position: number }>
): number {
  const stage = pipelineStages.find((s) => s.id === opp.pipelineStageId);
  return stage?.position ?? -1;
}

function formatTalkTime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
}

// ── Readymode Upload Section ─────────────────────────────────────

function ReadymodeUpload({
  onUpload,
}: {
  onUpload: (data: ReadymodeData) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target?.result as string;
        const records = parseReadymodeCSV(text);
        if (records.length === 0) {
          alert("No call records found in this CSV. Make sure it's a Readymode call log export.");
          return;
        }

        const dates = records.map((r) => r.logTime.getTime());
        const data: ReadymodeData = {
          records,
          dateRange: {
            start: new Date(Math.min(...dates)).toISOString(),
            end: new Date(Math.max(...dates)).toISOString(),
          },
          uploadedAt: new Date().toISOString(),
          fileName: file.name,
        };
        saveReadymodeData(data);
        onUpload(data);
      };
      reader.readAsText(file);
    },
    [onUpload]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file?.name.endsWith(".csv")) handleFile(file);
    },
    [handleFile]
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
        dragging
          ? "border-orange-400 bg-orange-50"
          : "border-slate-300 bg-slate-50"
      }`}
    >
      <Upload className="w-8 h-8 text-slate-400 mx-auto mb-3" />
      <p className="text-sm font-medium text-slate-700 mb-1">
        Upload Readymode Call Log
      </p>
      <p className="text-xs text-slate-500 mb-4">
        Drop a CSV here or click to browse
      </p>
      <button
        onClick={() => fileRef.current?.click()}
        className="px-4 py-2 bg-orange-600 text-white text-sm font-medium rounded-lg hover:bg-orange-700 transition-colors"
      >
        Choose File
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
        }}
      />
    </div>
  );
}

// ── Readymode Metrics Display ────────────────────────────────────

function ReadymodeSection({
  data,
  metrics,
  onReplace,
  onClear,
}: {
  data: ReadymodeData;
  metrics: ReadymodeMetrics;
  onReplace: (data: ReadymodeData) => void;
  onClear: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target?.result as string;
        const records = parseReadymodeCSV(text);
        if (records.length === 0) {
          alert("No call records found in this CSV. Make sure it's a Readymode call log export.");
          return;
        }
        const dates = records.map((r) => r.logTime.getTime());
        const newData: ReadymodeData = {
          records,
          dateRange: {
            start: new Date(Math.min(...dates)).toISOString(),
            end: new Date(Math.max(...dates)).toISOString(),
          },
          uploadedAt: new Date().toISOString(),
          fileName: file.name,
        };
        saveReadymodeData(newData);
        onReplace(newData);
      };
      reader.readAsText(file);
    },
    [onReplace]
  );

  const dateLabel = `${new Date(data.dateRange.start).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric" }
  )} – ${new Date(data.dateRange.end).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Readymode Call Activity
          </h2>
          <p className="text-xs text-slate-500">
            {dateLabel} · {data.fileName} ·{" "}
            {metrics.totalDials.toLocaleString()} calls across{" "}
            {metrics.callingDays} days
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fileRef.current?.click()}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            Replace CSV
          </button>
          <button
            onClick={onClear}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
          >
            Clear
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
          />
        </div>
      </div>

      {/* Primary call KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <MetricBox
          label="Total Dials"
          value={metrics.totalDials.toLocaleString()}
          sublabel={`${metrics.dialsPerDay}/day avg`}
          icon={<Phone className="w-4 h-4 text-orange-500" />}
        />
        <MetricBox
          label="Connects"
          value={metrics.connects.toLocaleString()}
          sublabel={`${formatPercent(metrics.connectRate)} rate`}
          icon={<PhoneCall className="w-4 h-4 text-emerald-500" />}
        />
        <MetricBox
          label="Leads"
          value={String(metrics.leads)}
          sublabel={
            metrics.leads > 0
              ? `1 per ${metrics.dialsPerLead} dials`
              : "no leads yet"
          }
          icon={<Target className="w-4 h-4 text-blue-500" />}
        />
        <MetricBox
          label="Lead Rate"
          value={metrics.connects > 0 ? formatPercent(metrics.leadRate) : "—"}
          sublabel="of connects"
          icon={<TrendingUp className="w-4 h-4 text-purple-500" />}
        />
        <MetricBox
          label="Talk Time"
          value={`${metrics.totalTalkTimeMin}m`}
          sublabel={`${formatTalkTime(metrics.avgTalkTimeSec)} avg/connect`}
          icon={<Clock className="w-4 h-4 text-amber-500" />}
        />
        <MetricBox
          label="Non-Connects"
          value={(metrics.totalDials - metrics.connects).toLocaleString()}
          sublabel={`${formatPercent(
            100 - metrics.connectRate
          )} of dials`}
          icon={<PhoneOff className="w-4 h-4 text-slate-400" />}
        />
      </div>

      {/* Agent Performance + Disposition side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Agent breakdown */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-400" />
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Agent Performance
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr className="text-slate-500 text-left">
                  <th className="px-5 py-3 font-medium">Agent</th>
                  <th className="px-4 py-3 font-medium text-right">Dials</th>
                  <th className="px-4 py-3 font-medium text-right">
                    Connects
                  </th>
                  <th className="px-4 py-3 font-medium text-right">Rate</th>
                  <th className="px-4 py-3 font-medium text-right">Leads</th>
                  <th className="px-4 py-3 font-medium text-right">
                    Talk Time
                  </th>
                </tr>
              </thead>
              <tbody>
                {metrics.byAgent.map((agent) => (
                  <tr
                    key={agent.name}
                    className="border-t border-slate-100 hover:bg-slate-50"
                  >
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {agent.name}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {agent.dials.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {agent.connects}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={
                          agent.connectRate >= 35
                            ? "text-emerald-600 font-medium"
                            : agent.connectRate >= 25
                            ? "text-amber-600 font-medium"
                            : "text-red-500 font-medium"
                        }
                      >
                        {formatPercent(agent.connectRate)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-blue-600">
                      {agent.leads}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {agent.totalTalkTimeMin}m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Disposition breakdown */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex items-center gap-2">
            <Zap className="w-4 h-4 text-slate-400" />
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Call Dispositions
            </h3>
          </div>
          <div className="p-5 space-y-2.5">
            {metrics.dispositions.map(({ type, count, pct }) => {
              const color = getDispositionColor(type);
              return (
                <div key={type} className="flex items-center gap-3">
                  <span className="text-sm text-slate-700 w-36 truncate">
                    {type}
                  </span>
                  <div className="flex-1 bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <div
                      className={`${color} h-full rounded-full transition-all`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-sm font-medium text-slate-900 w-16 text-right">
                    {count}
                  </span>
                  <span className="text-xs text-slate-400 w-10 text-right">
                    {pct.toFixed(0)}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Daily trend */}
      {metrics.byDay.length > 1 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-100">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Daily Call Activity
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr className="text-slate-500 text-left">
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium text-right">Dials</th>
                  <th className="px-4 py-3 font-medium text-right">
                    Connects
                  </th>
                  <th className="px-4 py-3 font-medium text-right">
                    Connect %
                  </th>
                  <th className="px-4 py-3 font-medium text-right">Leads</th>
                </tr>
              </thead>
              <tbody>
                {metrics.byDay.map((day) => (
                  <tr
                    key={day.date}
                    className="border-t border-slate-100 hover:bg-slate-50"
                  >
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {day.dateLabel}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {day.dials.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {day.connects}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={
                          day.connectRate >= 35
                            ? "text-emerald-600 font-medium"
                            : day.connectRate >= 25
                            ? "text-amber-600 font-medium"
                            : "text-red-500 font-medium"
                        }
                      >
                        {formatPercent(day.connectRate)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-blue-600">
                      {day.leads}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* List Breakdown */}
      {metrics.byList.length > 0 && (
        <ListBreakdown lists={metrics.byList} totalDials={metrics.totalDials} />
      )}

      {metrics.byList.length === 0 && (
        <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-6 text-center">
          <List className="w-6 h-6 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-600">
            List Breakdown
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Add a "List" or "Campaign" column to your Readymode export to see
            performance by distress list
          </p>
        </div>
      )}
    </div>
  );
}

function ListBreakdown({
  lists,
  totalDials,
}: {
  lists: ListMetrics[];
  totalDials: number;
}) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-slate-100 flex items-center gap-2">
        <List className="w-4 h-4 text-slate-400" />
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          List Breakdown
        </h3>
        <span className="ml-auto text-xs text-slate-400">
          {lists.length} {lists.length === 1 ? "list" : "lists"}
        </span>
      </div>

      {/* Visual share bars */}
      <div className="p-5 space-y-3 border-b border-slate-100">
        {lists.map((list) => {
          const pct = totalDials > 0 ? (list.dials / totalDials) * 100 : 0;
          return (
            <div key={list.name} className="flex items-center gap-3">
              <span className="text-sm font-medium text-slate-700 w-48 truncate">
                {list.name}
              </span>
              <div className="flex-1 bg-slate-100 rounded-full h-3 overflow-hidden">
                <div
                  className="bg-orange-500 h-full rounded-full transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-sm font-semibold text-slate-900 w-16 text-right">
                {list.dials.toLocaleString()}
              </span>
              <span className="text-xs text-slate-400 w-12 text-right">
                {pct.toFixed(0)}%
              </span>
            </div>
          );
        })}
      </div>

      {/* Detailed table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="text-slate-500 text-left">
              <th className="px-5 py-3 font-medium">List</th>
              <th className="px-4 py-3 font-medium text-right">Dials</th>
              <th className="px-4 py-3 font-medium text-right">Connects</th>
              <th className="px-4 py-3 font-medium text-right">Connect %</th>
              <th className="px-4 py-3 font-medium text-right">Leads</th>
              <th className="px-4 py-3 font-medium text-right">Lead %</th>
              <th className="px-4 py-3 font-medium text-right">Talk Time</th>
              <th className="px-4 py-3 font-medium text-right">Dials/Lead</th>
              <th className="px-4 py-3 font-medium">Top Disposition</th>
            </tr>
          </thead>
          <tbody>
            {lists.map((list) => (
              <tr
                key={list.name}
                className="border-t border-slate-100 hover:bg-slate-50"
              >
                <td className="px-5 py-3 font-medium text-slate-900 max-w-[200px] truncate">
                  {list.name}
                </td>
                <td className="px-4 py-3 text-right text-slate-700">
                  {list.dials.toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right text-slate-700">
                  {list.connects.toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right">
                  <span
                    className={
                      list.connectRate >= 35
                        ? "text-emerald-600 font-medium"
                        : list.connectRate >= 25
                        ? "text-amber-600 font-medium"
                        : "text-red-500 font-medium"
                    }
                  >
                    {formatPercent(list.connectRate)}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-medium text-blue-600">
                  {list.leads}
                </td>
                <td className="px-4 py-3 text-right text-slate-600">
                  {list.connects > 0 ? formatPercent(list.leadRate) : "—"}
                </td>
                <td className="px-4 py-3 text-right text-slate-600">
                  {list.totalTalkTimeMin}m
                </td>
                <td className="px-4 py-3 text-right text-slate-600">
                  {list.dialsPerLead > 0 ? list.dialsPerLead : "—"}
                </td>
                <td className="px-4 py-3 text-slate-600 max-w-[140px] truncate">
                  {list.topDisposition || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function getDispositionColor(type: string): string {
  const t = type.trim().toLowerCase();
  if (t === "callback" || t === "transfer") return "bg-emerald-500";
  if (t === "not interested") return "bg-slate-400";
  if (t === "answering machine") return "bg-amber-400";
  if (t === "not available") return "bg-orange-300";
  if (t === "do not call") return "bg-red-400";
  if (t === "wrong number") return "bg-rose-300";
  if (t === "sold") return "bg-blue-400";
  return "bg-slate-300";
}

// ── Pipeline Results Section (GHL) ───────────────────────────────

interface WeekKpis {
  label: string;
  shortLabel: string;
  leads: number;
  offers: number;
  contracts: number;
  closedWon: number;
  revenue: number;
  disqualified: number;
}

function computeWeekKpis(
  offset: number,
  ccLeadMgmt: Opportunity[],
  ccAcquisitions: Opportunity[],
  ccDisposition: Opportunity[],
  stageMap: Record<string, string>,
  acqStages: Array<{ id: string; name: string; position: number }>
): WeekKpis {
  const { start, end } = getWeekRange(offset);
  const label = `${start.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })} – ${new Date(end.getTime() - 1).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })}`;
  const shortLabel = start.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

  const leads = ccLeadMgmt.filter((o) =>
    isInRange(o.createdAt, start, end)
  ).length;

  const offerSentPos =
    acqStages.find((s) => STAGE_PATTERNS.offerSent.test(s.name))?.position ?? 2;
  const offers = ccAcquisitions.filter((o) => {
    const pos = stagePosition(o, stageMap, acqStages);
    if (pos < offerSentPos) return false;
    return (
      isInRange(o.lastStageChangeAt, start, end) ||
      isInRange(o.createdAt, start, end)
    );
  }).length;

  const contracts = ccAcquisitions.filter((o) => {
    const isContract =
      matchStage(o, stageMap, STAGE_PATTERNS.underContract) ||
      o.status === "won";
    if (!isContract) return false;
    return (
      isInRange(o.lastStageChangeAt, start, end) ||
      isInRange(o.lastStatusChangeAt, start, end)
    );
  }).length;

  const closedWonDeals = ccDisposition.filter((o) => {
    if (!isClosedWon(o)) return false;
    return (
      isInRange(o.lastStatusChangeAt, start, end) ||
      isInRange(o.lastStageChangeAt, start, end)
    );
  });
  const revenue = closedWonDeals.reduce((sum, o) => sum + getDealRevenue(o), 0);

  const disqualified = ccAcquisitions.filter((o) => {
    const isDisq =
      matchStage(o, stageMap, STAGE_PATTERNS.notQualified) ||
      matchStage(o, stageMap, STAGE_PATTERNS.dnc) ||
      matchStage(o, stageMap, STAGE_PATTERNS.closedLost);
    if (!isDisq) return false;
    return (
      isInRange(o.lastStageChangeAt, start, end) ||
      isInRange(o.lastStatusChangeAt, start, end)
    );
  }).length;

  return {
    label,
    shortLabel,
    leads,
    offers,
    contracts,
    closedWon: closedWonDeals.length,
    revenue,
    disqualified,
  };
}

// ── Main Page Component ──────────────────────────────────────────

export function ColdCalling() {
  const [monthOffset, setMonthOffset] = useState(0);
  const [expanded, setExpanded] = useState<ExpandedCard>(null);
  const [readymodeData, setReadymodeData] = useState<ReadymodeData | null>(
    () => loadReadymodeData()
  );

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
  const acqStages = acqPipeline?.stages ?? [];

  const ccLeadMgmt = useMemo(
    () => leadManagement.filter(isReadymodeLead),
    [leadManagement]
  );

  const ccAcquisitions = useMemo(
    () => acquisitions.filter(isReadymodeLead),
    [acquisitions]
  );

  const ccDisposition = useMemo(
    () => disposition.filter(isReadymodeLead),
    [disposition]
  );

  const ccAllDeals = useMemo(
    () => allDeals.filter(isReadymodeLead),
    [allDeals]
  );

  const { start: monthStart, end: monthEnd } = getMonthRange(monthOffset);

  const readymodeMetrics = useMemo(
    () => (readymodeData ? computeMetrics(readymodeData.records) : null),
    [readymodeData]
  );

  const kpis = useMemo(() => {
    const leadsThisMonth = ccLeadMgmt.filter((o) =>
      isInMonth(o.createdAt, monthStart, monthEnd)
    );

    const offerSentPos =
      acqStages.find((s) => STAGE_PATTERNS.offerSent.test(s.name))?.position ??
      2;
    const offersThisMonth = ccAcquisitions.filter((o) => {
      const pos = stagePosition(o, stageMap, acqStages);
      if (pos < offerSentPos) return false;
      return (
        isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
        isInMonth(o.createdAt, monthStart, monthEnd)
      );
    });

    const contractsThisMonth = ccAcquisitions.filter((o) => {
      const isContract =
        matchStage(o, stageMap, STAGE_PATTERNS.underContract) ||
        o.status === "won";
      if (!isContract) return false;
      return (
        isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
        isInMonth(o.lastStatusChangeAt, monthStart, monthEnd)
      );
    });

    const closedWonThisMonth = ccAllDeals.filter((o) => {
      if (!isClosedWon(o)) return false;
      return (
        isInMonth(o.lastStatusChangeAt, monthStart, monthEnd) ||
        isInMonth(o.lastStageChangeAt, monthStart, monthEnd)
      );
    });
    const revenue = closedWonThisMonth.reduce(
      (sum, o) => sum + getDealRevenue(o),
      0
    );

    const disqualified = ccAcquisitions.filter((o) => {
      const isDisq =
        matchStage(o, stageMap, STAGE_PATTERNS.notQualified) ||
        matchStage(o, stageMap, STAGE_PATTERNS.dnc) ||
        matchStage(o, stageMap, STAGE_PATTERNS.closedLost);
      if (!isDisq) return false;
      return (
        isInMonth(o.lastStageChangeAt, monthStart, monthEnd) ||
        isInMonth(o.lastStatusChangeAt, monthStart, monthEnd)
      );
    });

    const leadToOffer =
      leadsThisMonth.length > 0
        ? (offersThisMonth.length / leadsThisMonth.length) * 100
        : 0;

    const leadToContract =
      leadsThisMonth.length > 0
        ? (contractsThisMonth.length / leadsThisMonth.length) * 100
        : 0;

    return {
      leads: leadsThisMonth.length,
      leadsDeals: leadsThisMonth,
      offers: offersThisMonth.length,
      offersDeals: offersThisMonth,
      contracts: contractsThisMonth.length,
      contractDeals: contractsThisMonth,
      closedWon: closedWonThisMonth.length,
      closedWonDeals: closedWonThisMonth,
      revenue,
      disqualified: disqualified.length,
      leadToOffer,
      leadToContract,
    };
  }, [ccLeadMgmt, ccAcquisitions, ccAllDeals, stageMap, acqStages, monthStart, monthEnd]);

  const stageDistribution = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const opp of ccAcquisitions) {
      if (opp.status === "lost" || opp.status === "abandoned") continue;
      const name = stageMap[opp.pipelineStageId] ?? "Unknown";
      counts[name] = (counts[name] || 0) + 1;
    }
    return Object.entries(counts)
      .map(([stage, count]) => ({ stage, count }))
      .sort((a, b) => b.count - a.count);
  }, [ccAcquisitions, stageMap]);

  const weeklyTrend = useMemo(() => {
    const weeks: WeekKpis[] = [];
    for (let i = -3; i <= 0; i++) {
      weeks.push(
        computeWeekKpis(i, ccLeadMgmt, ccAcquisitions, ccDisposition, stageMap, acqStages)
      );
    }
    return weeks;
  }, [ccLeadMgmt, ccAcquisitions, ccDisposition, stageMap, acqStages]);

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
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">Cold Calling</h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-700">
              Readymode
            </span>
          </div>
          <p className="text-slate-500 mt-1">
            Call activity + pipeline results
          </p>
        </div>
      </div>

      {/* ═══ SECTION 1: Readymode Call Activity ═══ */}
      {readymodeData && readymodeMetrics ? (
        <ReadymodeSection
          data={readymodeData}
          metrics={readymodeMetrics}
          onReplace={setReadymodeData}
          onClear={() => {
            clearReadymodeData();
            setReadymodeData(null);
          }}
        />
      ) : (
        <ReadymodeUpload onUpload={setReadymodeData} />
      )}

      {/* ═══ SECTION 2: Pipeline Results (GHL) ═══ */}
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">
            Pipeline Results
          </h2>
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
              {formatMonthLabel(monthOffset)}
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

        {/* Active leads banner */}
        <div className="bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200 rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-orange-100 rounded-lg">
              <Phone className="w-5 h-5 text-orange-600" />
            </div>
            <div>
              <p className="text-sm font-medium text-orange-900">
                Readymode Leads in Pipeline
              </p>
              <p className="text-xs text-orange-600">
                {ccLeadMgmt.filter(
                  (o) => o.status !== "lost" && o.status !== "abandoned"
                ).length}{" "}
                in Lead Mgmt ·{" "}
                {ccAcquisitions.filter(
                  (o) => o.status !== "lost" && o.status !== "abandoned"
                ).length}{" "}
                in Acquisitions
              </p>
            </div>
          </div>
          <p className="text-3xl font-bold text-orange-900">
            {
              ccLeadMgmt.filter(
                (o) => o.status !== "lost" && o.status !== "abandoned"
              ).length +
              ccAcquisitions.filter(
                (o) => o.status !== "lost" && o.status !== "abandoned"
              ).length
            }
          </p>
        </div>

        {/* Primary KPIs */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <button onClick={() => toggleCard("leads")} className="text-left">
            <StatCard
              title="Leads Pushed"
              value={kpis.leads}
              subtitle="to pipeline this month"
              icon={<Target className="w-5 h-5" />}
              className={`ring-2 ring-orange-100 cursor-pointer hover:ring-orange-300 transition-all ${
                expanded === "leads" ? "ring-orange-400" : ""
              }`}
            />
          </button>
          <button onClick={() => toggleCard("offers")} className="text-left">
            <StatCard
              title="Offers Made"
              value={kpis.offers}
              subtitle="offers this month"
              icon={<Send className="w-5 h-5" />}
              className={`ring-2 ring-orange-100 cursor-pointer hover:ring-orange-300 transition-all ${
                expanded === "offers" ? "ring-orange-400" : ""
              }`}
            />
          </button>
          <button
            onClick={() => toggleCard("contracts")}
            className="text-left"
          >
            <StatCard
              title="Contracts"
              value={kpis.contracts}
              subtitle="under contract this month"
              icon={<FileText className="w-5 h-5" />}
              className={`ring-2 ring-orange-100 cursor-pointer hover:ring-orange-300 transition-all ${
                expanded === "contracts" ? "ring-orange-400" : ""
              }`}
            />
          </button>
          <button onClick={() => toggleCard("closed")} className="text-left">
            <StatCard
              title="Deals Closed"
              value={
                kpis.closedWon > 0
                  ? `${kpis.closedWon} · ${formatCurrency(kpis.revenue)}`
                  : "0"
              }
              subtitle="closed won & profit"
              icon={<Trophy className="w-5 h-5" />}
              className={`ring-2 ring-emerald-100 cursor-pointer hover:ring-emerald-300 transition-all ${
                expanded === "closed" ? "ring-emerald-400" : ""
              }`}
            />
          </button>
        </div>

        {/* Expanded detail table */}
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
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <MetricBox
            label="Disqualified"
            value={String(kpis.disqualified)}
            icon={<X className="w-4 h-4 text-red-500" />}
          />
          <MetricBox
            label="Lead → Offer"
            value={kpis.leads > 0 ? formatPercent(kpis.leadToOffer) : "—"}
            sublabel="conversion rate"
            icon={<TrendingUp className="w-4 h-4 text-orange-500" />}
          />
          <MetricBox
            label="Lead → Contract"
            value={kpis.leads > 0 ? formatPercent(kpis.leadToContract) : "—"}
            sublabel="conversion rate"
            icon={<TrendingUp className="w-4 h-4 text-blue-500" />}
          />
          <MetricBox
            label="Avg Deal Size"
            value={
              kpis.closedWon > 0
                ? formatCurrency(kpis.revenue / kpis.closedWon)
                : "—"
            }
            sublabel="per closed deal"
            icon={<BarChart3 className="w-4 h-4 text-emerald-500" />}
          />
        </div>

        {/* Stage Distribution */}
        {stageDistribution.length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Pipeline Stage Distribution
              </h3>
            </div>
            <div className="p-5 space-y-3">
              {stageDistribution.map(({ stage, count }) => {
                const total = ccAcquisitions.filter(
                  (o) => o.status !== "lost" && o.status !== "abandoned"
                ).length;
                const pct = total > 0 ? (count / total) * 100 : 0;
                return (
                  <div key={stage} className="flex items-center gap-3">
                    <span className="text-sm font-medium text-slate-700 w-40 truncate">
                      {stage}
                    </span>
                    <div className="flex-1 bg-slate-100 rounded-full h-3 overflow-hidden">
                      <div
                        className="bg-orange-500 h-full rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-sm font-semibold text-slate-900 w-12 text-right">
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Weekly Trend */}
        <WowTrendTable weeks={weeklyTrend} />
      </div>
    </div>
  );
}

// ── Shared Components ────────────────────────────────────────────

function WowTrendTable({ weeks }: { weeks: WeekKpis[] }) {
  const rows: Array<{
    label: string;
    key: keyof WeekKpis;
    format?: "currency";
  }> = [
    { label: "Leads Pushed", key: "leads" },
    { label: "Offers Made", key: "offers" },
    { label: "Contracts", key: "contracts" },
    { label: "Deals Closed", key: "closedWon" },
    { label: "Revenue", key: "revenue", format: "currency" },
    { label: "Disqualified", key: "disqualified" },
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
              <th className="px-5 py-3 text-left font-medium text-slate-500 sticky left-0 bg-slate-50">
                Metric
              </th>
              {weeks.map((w) => (
                <th
                  key={w.label}
                  className="px-4 py-3 text-center font-medium text-slate-500"
                >
                  {w.shortLabel}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                className="border-t border-slate-100 hover:bg-slate-50"
              >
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

                  const valueStr =
                    row.format === "currency"
                      ? formatCurrency(val)
                      : String(val);

                  return (
                    <td key={w.label} className="px-4 py-3 text-center">
                      <span className="font-semibold text-slate-900">
                        {valueStr}
                      </span>
                      {hasDelta && !deltaFlat && (
                        <div
                          className={`text-xs ${
                            deltaUp ? "text-emerald-600" : "text-red-500"
                          }`}
                        >
                          {deltaUp ? "↑" : "↓"}
                          {Math.abs(deltaPct).toFixed(0)}%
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
    leads: { title: "Leads Pushed", deals: kpis.leadsDeals },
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
              <th className="px-5 py-3 font-medium">Assigned To</th>
              {type === "closed" && (
                <th className="px-5 py-3 font-medium text-right">Profit</th>
              )}
              <th className="px-5 py-3 font-medium">Created</th>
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
                <td className="px-5 py-3 text-slate-600">
                  {d.assignedTo ? USERS[d.assignedTo] ?? "Unknown" : "—"}
                </td>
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
                  colSpan={6}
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
