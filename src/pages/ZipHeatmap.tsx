import { useMemo, useState } from "react";
import { useAllOpportunities } from "@/hooks/useGhlData";
import {
  CUSTOM_FIELDS,
  getDealRevenue,
  getCloseDate,
  isClosedWon,
  type Opportunity,
} from "@/types/ghl";

const STATE_ZIP_REGEX = /\b[A-Z]{2}\s+(\d{5})(?:-\d{4})?\b/i;
const LAST_ZIP_REGEX = /\b(\d{5})(?:-\d{4})?\b/g;

function parseZipFromString(str: string): string | null {
  const stateMatch = str.match(STATE_ZIP_REGEX);
  if (stateMatch) return stateMatch[1];
  const allMatches = [...str.matchAll(LAST_ZIP_REGEX)];
  if (allMatches.length > 0) return allMatches[allMatches.length - 1][1];
  return null;
}

function extractZip(opp: Opportunity): string | null {
  const addrField = opp.customFields?.find(
    (f) => f.id === CUSTOM_FIELDS.propertyAddress
  );
  const addrStr = addrField?.fieldValueString ?? "";
  return parseZipFromString(addrStr) ?? parseZipFromString(opp.name);
}

interface ZipRow {
  zip: string;
  contracts: number;
  closedDeals: number;
  total: number;
  revenue: number;
  contractOpps: Opportunity[];
  closedOpps: Opportunity[];
}

type SortKey = "zip" | "contracts" | "closedDeals" | "total" | "revenue";

export function ZipHeatmap() {
  const { acquisitions, disposition, archive2024, archive2025, isLoading } =
    useAllOpportunities();
  const [sortKey, setSortKey] = useState<SortKey>("total");
  const [sortAsc, setSortAsc] = useState(false);

  const allDisposition = useMemo(
    () => [...disposition, ...archive2024, ...archive2025],
    [disposition, archive2024, archive2025]
  );

  const rows = useMemo(() => {
    const map = new Map<string, ZipRow>();

    const ensure = (zip: string): ZipRow => {
      if (!map.has(zip))
        map.set(zip, {
          zip,
          contracts: 0,
          closedDeals: 0,
          total: 0,
          revenue: 0,
          contractOpps: [],
          closedOpps: [],
        });
      return map.get(zip)!;
    };

    for (const o of acquisitions) {
      if (!isClosedWon(o)) continue;
      const zip = extractZip(o);
      if (!zip) continue;
      const row = ensure(zip);
      row.contracts++;
      row.total++;
      row.contractOpps.push(o);
    }

    for (const o of allDisposition) {
      if (!isClosedWon(o)) continue;
      const zip = extractZip(o);
      if (!zip) continue;
      const row = ensure(zip);
      row.closedDeals++;
      row.total++;
      row.revenue += getDealRevenue(o);
      row.closedOpps.push(o);
    }

    return Array.from(map.values());
  }, [acquisitions, allDisposition]);

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const av = a[sortKey] as number | string;
      const bv = b[sortKey] as number | string;
      if (typeof av === "string") return sortAsc ? av.localeCompare(bv as string) : (bv as string).localeCompare(av);
      return sortAsc ? (av as number) - (bv as number) : (bv as number) - (av as number);
    });
    return copy;
  }, [rows, sortKey, sortAsc]);

  const maxTotal = useMemo(
    () => Math.max(1, ...rows.map((r) => r.total)),
    [rows]
  );

  const totalContracts = rows.reduce((s, r) => s + r.contracts, 0);
  const totalClosed = rows.reduce((s, r) => s + r.closedDeals, 0);
  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
  const noZipContracts = acquisitions.filter(
    (o) => isClosedWon(o) && !extractZip(o)
  ).length;
  const noZipClosed = allDisposition.filter(
    (o) => isClosedWon(o) && !extractZip(o)
  ).length;

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(key === "zip");
    }
  }

  const fmt = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });

  const [expanded, setExpanded] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64 text-slate-400">
        Loading opportunity data...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white">
          Zip Code Performance
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          All-time contracts &amp; closed deals by property zip code
        </p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-4 gap-4">
        <SummaryCard label="Zip Codes" value={rows.length} />
        <SummaryCard label="Total Contracts" value={totalContracts} />
        <SummaryCard label="Total Closed Deals" value={totalClosed} />
        <SummaryCard label="Total Revenue" value={fmt.format(totalRevenue)} />
      </div>

      {(noZipContracts > 0 || noZipClosed > 0) && (
        <p className="text-xs text-amber-400">
          {noZipContracts + noZipClosed} deal(s) excluded — no zip code found in
          address ({noZipContracts} contracts, {noZipClosed} closed)
        </p>
      )}

      {/* Heatmap table */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-700 text-slate-400 text-xs uppercase tracking-wider">
                <SortTh
                  label="Zip Code"
                  sortKey="zip"
                  current={sortKey}
                  asc={sortAsc}
                  onClick={toggleSort}
                />
                <SortTh
                  label="Contracts"
                  sortKey="contracts"
                  current={sortKey}
                  asc={sortAsc}
                  onClick={toggleSort}
                />
                <SortTh
                  label="Closed Deals"
                  sortKey="closedDeals"
                  current={sortKey}
                  asc={sortAsc}
                  onClick={toggleSort}
                />
                <SortTh
                  label="Total"
                  sortKey="total"
                  current={sortKey}
                  asc={sortAsc}
                  onClick={toggleSort}
                />
                <SortTh
                  label="Revenue"
                  sortKey="revenue"
                  current={sortKey}
                  asc={sortAsc}
                  onClick={toggleSort}
                />
                <th className="px-4 py-3 text-right">Heat</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((row, i) => {
                const intensity = row.total / maxTotal;
                const bg = heatColor(intensity);
                const isExpanded = expanded === row.zip;
                return (
                  <Fragment key={row.zip}>
                    <tr
                      className="border-b border-slate-700/50 cursor-pointer hover:bg-slate-700/30 transition-colors"
                      onClick={() =>
                        setExpanded(isExpanded ? null : row.zip)
                      }
                    >
                      <td className="px-4 py-3 font-mono font-semibold text-white">
                        {row.zip}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-200">
                        {row.contracts}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-200">
                        {row.closedDeals}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-white">
                        {row.total}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-400">
                        {fmt.format(row.revenue)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div
                          className="inline-block w-16 h-5 rounded"
                          style={{ backgroundColor: bg }}
                        />
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td
                          colSpan={6}
                          className="bg-slate-900/60 px-6 py-4"
                        >
                          <ExpandedZipDetail row={row} fmt={fmt} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {sorted.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No won deals with parseable zip codes found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

import { Fragment } from "react";

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
      <p className="text-xs text-slate-400 uppercase tracking-wider">{label}</p>
      <p className="text-2xl font-bold text-white mt-1">{value}</p>
    </div>
  );
}

function SortTh({
  label,
  sortKey: key,
  current,
  asc,
  onClick,
}: {
  label: string;
  sortKey: SortKey;
  current: SortKey;
  asc: boolean;
  onClick: (k: SortKey) => void;
}) {
  const active = current === key;
  return (
    <th
      className="px-4 py-3 text-right cursor-pointer select-none hover:text-white transition-colors first:text-left"
      onClick={() => onClick(key)}
    >
      {label}
      {active && (
        <span className="ml-1 text-blue-400">{asc ? "▲" : "▼"}</span>
      )}
    </th>
  );
}

function heatColor(intensity: number): string {
  const clamped = Math.max(0, Math.min(1, intensity));
  if (clamped === 0) return "rgba(30, 58, 138, 0.15)";
  const r = Math.round(30 + clamped * 195);
  const g = Math.round(58 + clamped * (80 - 58));
  const b = Math.round(138 - clamped * 100);
  const a = 0.25 + clamped * 0.75;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function ExpandedZipDetail({
  row,
  fmt,
}: {
  row: ZipRow;
  fmt: Intl.NumberFormat;
}) {
  return (
    <div className="space-y-4">
      {row.contractOpps.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-blue-400 uppercase tracking-wider mb-2">
            Contracts (Acquisitions — Won)
          </h4>
          <DealTable opps={row.contractOpps} fmt={fmt} showRevenue={false} />
        </div>
      )}
      {row.closedOpps.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-2">
            Closed Deals (Disposition — Won)
          </h4>
          <DealTable opps={row.closedOpps} fmt={fmt} showRevenue />
        </div>
      )}
    </div>
  );
}

function DealTable({
  opps,
  fmt,
  showRevenue,
}: {
  opps: Opportunity[];
  fmt: Intl.NumberFormat;
  showRevenue: boolean;
}) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-slate-500 border-b border-slate-700">
          <th className="text-left py-1.5 pr-4">Property</th>
          <th className="text-left py-1.5 pr-4">Contact</th>
          <th className="text-right py-1.5 pr-4">Close Date</th>
          {showRevenue && <th className="text-right py-1.5">Profit</th>}
        </tr>
      </thead>
      <tbody>
        {opps.map((o) => {
          const cd = getCloseDate(o);
          const dateStr = cd
            ? cd.toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })
            : new Date(o.lastStatusChangeAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              });
          return (
            <tr
              key={o.id}
              className="border-b border-slate-800 text-slate-300"
            >
              <td className="py-1.5 pr-4 max-w-[250px] truncate">{o.name}</td>
              <td className="py-1.5 pr-4">{o.contact?.name ?? "—"}</td>
              <td className="py-1.5 pr-4 text-right">{dateStr}</td>
              {showRevenue && (
                <td className="py-1.5 text-right text-emerald-400">
                  {fmt.format(getDealRevenue(o))}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
