export interface CallRecord {
  id: number;
  agent: string;
  logTime: Date;
  phone: string;
  logType: string;
  abbreviation: string;
  firstName: string;
  lastName: string;
  city: string;
  address: string;
  zipCode: string;
  state: string;
  talkTimeSeconds: number;
  listName: string;
}

export interface ReadymodeData {
  records: CallRecord[];
  dateRange: { start: string; end: string };
  uploadedAt: string;
  fileName: string;
}

export interface AgentMetrics {
  name: string;
  dials: number;
  connects: number;
  connectRate: number;
  leads: number;
  leadRate: number;
  totalTalkTimeMin: number;
  avgTalkTimeSec: number;
  dialsPerLead: number;
}

export interface DailyMetrics {
  date: string;
  dateLabel: string;
  dials: number;
  connects: number;
  leads: number;
  connectRate: number;
}

export interface ListMetrics {
  name: string;
  dials: number;
  connects: number;
  connectRate: number;
  leads: number;
  leadRate: number;
  totalTalkTimeMin: number;
  avgTalkTimeSec: number;
  dialsPerLead: number;
  topDisposition: string;
}

export interface ReadymodeMetrics {
  totalDials: number;
  connects: number;
  connectRate: number;
  leads: number;
  leadRate: number;
  dialsPerLead: number;
  totalTalkTimeMin: number;
  avgTalkTimeSec: number;
  dispositions: Array<{ type: string; count: number; pct: number }>;
  byAgent: AgentMetrics[];
  byDay: DailyMetrics[];
  byList: ListMetrics[];
  callingDays: number;
  dialsPerDay: number;
  dialsPerHour: number;
}

const NON_CONNECT_TYPES = new Set([
  "answering machine",
  "not available",
]);

const LEAD_TYPES = new Set([
  "callback",
  "transfer",
]);

function isConnect(logType: string): boolean {
  return !NON_CONNECT_TYPES.has(logType.trim().toLowerCase());
}

function isLead(logType: string): boolean {
  return LEAD_TYPES.has(logType.trim().toLowerCase());
}

function parseCSVRow(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function parseDatetime(str: string): Date | null {
  if (!str) return null;
  const match = str.match(
    /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)/i
  );
  if (!match) return null;
  const [, month, day, year, hourStr, min, sec, ampm] = match;
  let hour = parseInt(hourStr, 10);
  if (ampm.toUpperCase() === "PM" && hour !== 12) hour += 12;
  if (ampm.toUpperCase() === "AM" && hour === 12) hour = 0;
  return new Date(
    parseInt(year, 10),
    parseInt(month, 10) - 1,
    parseInt(day, 10),
    hour,
    parseInt(min, 10),
    parseInt(sec, 10)
  );
}

function computeTalkTime(recStart: string, recEnd: string): number {
  const start = parseDatetime(recStart);
  const end = parseDatetime(recEnd);
  if (!start || !end) return 0;
  const diff = (end.getTime() - start.getTime()) / 1000;
  return diff > 0 && diff < 3600 ? diff : 0;
}

type ColumnMap = Record<string, number>;

const HEADER_ALIASES: Record<string, string[]> = {
  id: ["call log id", "calllogid", "id"],
  agent: ["agent name", "agent", "agentname"],
  logTime: ["log time", "logtime"],
  phone: ["phone", "ph#1"],
  logType: ["log type", "logtype", "disposition"],
  abbreviation: ["abbreviation", "abbrev"],
  sentTo: ["sent to", "sentto"],
  callNotes: ["call notes", "callnotes", "notes"],
  recStart: ["recording start", "recordingstart"],
  recEnd: ["recording end", "recordingend"],
  firstName: ["first name", "firstname"],
  lastName: ["last name", "lastname"],
  city: ["city"],
  address: ["address"],
  zipCode: ["zip code", "zipcode", "zip"],
  state: ["state"],
  list: ["list", "list name", "listname", "campaign", "campaign name"],
};

function buildColumnMap(headerFields: string[]): ColumnMap {
  const normalized = headerFields.map((h) => h.trim().toLowerCase());
  const map: ColumnMap = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      const idx = normalized.indexOf(alias);
      if (idx !== -1) {
        map[key] = idx;
        break;
      }
    }
  }
  return map;
}

function col(fields: string[], map: ColumnMap, key: string): string {
  const idx = map[key];
  if (idx === undefined || idx >= fields.length) return "";
  return fields[idx].trim();
}

export function parseReadymodeCSV(csvText: string): CallRecord[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];

  const headerFields = parseCSVRow(lines[0]);
  const map = buildColumnMap(headerFields);

  if (map.agent === undefined || map.logTime === undefined || map.logType === undefined) {
    return [];
  }

  const records: CallRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const fields = parseCSVRow(lines[i]);
    if (fields.length < 5) continue;

    const agent = col(fields, map, "agent");
    const logTimeStr = col(fields, map, "logTime");
    const logType = col(fields, map, "logType");

    if (!agent || !logTimeStr || !logType) continue;
    const logTime = parseDatetime(logTimeStr);
    if (!logTime) continue;

    records.push({
      id: parseInt(col(fields, map, "id"), 10) || i,
      agent,
      logTime,
      phone: col(fields, map, "phone"),
      logType,
      abbreviation: col(fields, map, "abbreviation"),
      firstName: col(fields, map, "firstName"),
      lastName: col(fields, map, "lastName"),
      city: col(fields, map, "city"),
      address: col(fields, map, "address"),
      zipCode: col(fields, map, "zipCode"),
      state: col(fields, map, "state"),
      talkTimeSeconds: computeTalkTime(
        col(fields, map, "recStart"),
        col(fields, map, "recEnd")
      ),
      listName: col(fields, map, "list"),
    });
  }

  return records;
}

function computeGroupMetrics(
  recs: CallRecord[]
): Omit<ListMetrics, "name"> {
  const connectRecs = recs.filter((r) => isConnect(r.logType));
  const leadRecs = recs.filter((r) => isLead(r.logType));
  const talkSec = connectRecs.reduce((s, r) => s + r.talkTimeSeconds, 0);

  const dispCounts: Record<string, number> = {};
  for (const r of recs) {
    const t = r.logType.trim();
    if (t) dispCounts[t] = (dispCounts[t] || 0) + 1;
  }
  const topDisposition =
    Object.entries(dispCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

  return {
    dials: recs.length,
    connects: connectRecs.length,
    connectRate:
      recs.length > 0 ? (connectRecs.length / recs.length) * 100 : 0,
    leads: leadRecs.length,
    leadRate:
      connectRecs.length > 0
        ? (leadRecs.length / connectRecs.length) * 100
        : 0,
    totalTalkTimeMin: Math.round(talkSec / 60),
    avgTalkTimeSec:
      connectRecs.length > 0 ? Math.round(talkSec / connectRecs.length) : 0,
    dialsPerLead:
      leadRecs.length > 0 ? Math.round(recs.length / leadRecs.length) : 0,
    topDisposition,
  };
}

export function computeMetrics(records: CallRecord[]): ReadymodeMetrics {
  if (records.length === 0) {
    return {
      totalDials: 0,
      connects: 0,
      connectRate: 0,
      leads: 0,
      leadRate: 0,
      dialsPerLead: 0,
      totalTalkTimeMin: 0,
      avgTalkTimeSec: 0,
      dispositions: [],
      byAgent: [],
      byDay: [],
      byList: [],
      callingDays: 0,
      dialsPerDay: 0,
      dialsPerHour: 0,
    };
  }

  const totalDials = records.length;
  const connectRecords = records.filter((r) => isConnect(r.logType));
  const connects = connectRecords.length;
  const leadRecords = records.filter((r) => isLead(r.logType));
  const leads = leadRecords.length;
  const totalTalkSec = connectRecords.reduce(
    (sum, r) => sum + r.talkTimeSeconds,
    0
  );

  // Dispositions
  const dispCounts: Record<string, number> = {};
  for (const r of records) {
    const type = r.logType.trim();
    if (type) dispCounts[type] = (dispCounts[type] || 0) + 1;
  }
  const dispositions = Object.entries(dispCounts)
    .map(([type, count]) => ({
      type,
      count,
      pct: (count / totalDials) * 100,
    }))
    .sort((a, b) => b.count - a.count);

  // By agent
  const agentMap = new Map<string, CallRecord[]>();
  for (const r of records) {
    const existing = agentMap.get(r.agent) ?? [];
    existing.push(r);
    agentMap.set(r.agent, existing);
  }
  const byAgent: AgentMetrics[] = Array.from(agentMap.entries())
    .map(([name, recs]) => {
      const agentConnects = recs.filter((r) => isConnect(r.logType));
      const agentLeads = recs.filter((r) => isLead(r.logType));
      const agentTalkSec = agentConnects.reduce(
        (sum, r) => sum + r.talkTimeSeconds,
        0
      );
      return {
        name: name.replace(/_/g, " "),
        dials: recs.length,
        connects: agentConnects.length,
        connectRate:
          recs.length > 0 ? (agentConnects.length / recs.length) * 100 : 0,
        leads: agentLeads.length,
        leadRate:
          agentConnects.length > 0
            ? (agentLeads.length / agentConnects.length) * 100
            : 0,
        totalTalkTimeMin: Math.round(agentTalkSec / 60),
        avgTalkTimeSec:
          agentConnects.length > 0
            ? Math.round(agentTalkSec / agentConnects.length)
            : 0,
        dialsPerLead:
          agentLeads.length > 0
            ? Math.round(recs.length / agentLeads.length)
            : 0,
      };
    })
    .sort((a, b) => b.dials - a.dials);

  // By day
  const dayMap = new Map<string, CallRecord[]>();
  for (const r of records) {
    const key = r.logTime.toISOString().slice(0, 10);
    const existing = dayMap.get(key) ?? [];
    existing.push(r);
    dayMap.set(key, existing);
  }
  const byDay: DailyMetrics[] = Array.from(dayMap.entries())
    .map(([date, recs]) => {
      const dayConnects = recs.filter((r) => isConnect(r.logType)).length;
      const dayLeads = recs.filter((r) => isLead(r.logType)).length;
      return {
        date,
        dateLabel: new Date(date + "T12:00:00").toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
        dials: recs.length,
        connects: dayConnects,
        leads: dayLeads,
        connectRate: recs.length > 0 ? (dayConnects / recs.length) * 100 : 0,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  // By list
  const listMap = new Map<string, CallRecord[]>();
  for (const r of records) {
    const key = r.listName || "";
    if (!key) continue;
    const existing = listMap.get(key) ?? [];
    existing.push(r);
    listMap.set(key, existing);
  }
  const byList: ListMetrics[] = Array.from(listMap.entries())
    .map(([name, recs]) => ({ name, ...computeGroupMetrics(recs) }))
    .sort((a, b) => b.dials - a.dials);

  const callingDays = byDay.length;

  const firstCall = records.reduce(
    (min, r) => (r.logTime < min ? r.logTime : min),
    records[0].logTime
  );
  const lastCall = records.reduce(
    (max, r) => (r.logTime > max ? r.logTime : max),
    records[0].logTime
  );
  const totalHours =
    (lastCall.getTime() - firstCall.getTime()) / (1000 * 60 * 60);
  const dialsPerHour =
    totalHours > 0 ? Math.round(totalDials / totalHours) : totalDials;

  return {
    totalDials,
    connects,
    connectRate: totalDials > 0 ? (connects / totalDials) * 100 : 0,
    leads,
    leadRate: connects > 0 ? (leads / connects) * 100 : 0,
    dialsPerLead: leads > 0 ? Math.round(totalDials / leads) : 0,
    totalTalkTimeMin: Math.round(totalTalkSec / 60),
    avgTalkTimeSec: connects > 0 ? Math.round(totalTalkSec / connects) : 0,
    dispositions,
    byAgent,
    byDay,
    byList,
    callingDays,
    dialsPerDay: callingDays > 0 ? Math.round(totalDials / callingDays) : 0,
    dialsPerHour,
  };
}

const STORAGE_KEY = "ppp-readymode-data";

export function saveReadymodeData(data: ReadymodeData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // localStorage full or unavailable
  }
}

export function loadReadymodeData(): ReadymodeData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as ReadymodeData;
    data.records = data.records.map((r) => ({
      ...r,
      logTime: new Date(r.logTime),
    }));
    return data;
  } catch {
    return null;
  }
}

export function clearReadymodeData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
