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
  callSource: string;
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

export function parseReadymodeCSV(csvText: string): CallRecord[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];

  const records: CallRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const fields = parseCSVRow(lines[i]);
    if (fields.length < 33) continue;

    const agent = fields[1].trim();
    const logTimeStr = fields[2].trim();
    const logType = fields[5].trim();

    if (!agent || !logTimeStr || !logType) continue;
    const logTime = parseDatetime(logTimeStr);
    if (!logTime) continue;

    records.push({
      id: parseInt(fields[0], 10) || i,
      agent,
      logTime,
      phone: fields[4].trim(),
      logType,
      abbreviation: fields[6].trim(),
      firstName: fields[11].trim(),
      lastName: fields[12].trim(),
      city: fields[13].trim(),
      address: fields[14].trim(),
      zipCode: fields[15].trim(),
      state: fields[16].trim(),
      talkTimeSeconds: computeTalkTime(fields[9], fields[10]),
      callSource: fields[33]?.trim() ?? "",
    });
  }

  return records;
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

  const callingDays = byDay.length;

  // Estimate dials per hour from total talk time + non-connect time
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
