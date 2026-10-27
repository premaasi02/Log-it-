// Pure tracking + analysis logic. No React Native imports, so it can be tested with plain Node.

export type Mood = 'pos' | 'neg';
export type Theme = 'system' | 'light' | 'dark';

export type Settings = {
  from: string; // "07:00"
  until: string; // "22:00"
  everyMin: number; // 30 | 60 | 120 | 180
  affirmAt: string;
  beliefAt: string;
  dailyAt: string;
  weeklyAt: string; // Sundays
  monthlyAt: string; // last day of month
  theme: Theme;
  startDate: string; // "2026-10-27", day 1 of the 30-day challenge
  pausedOn?: string; // a day key; no check-ins that day
};

export type Belief = { felt: string; because: string; rewrite: string; at: string };

export type Data = {
  settings: Settings | null;
  checkins: Record<string, Record<string, Mood>>; // day -> "HH:MM" -> mood
  affirmations: string[];
  affirmDone: Record<string, string>; // day -> ISO time
  beliefs: Record<string, Belief>; // day -> belief
  handledResponse?: string; // last notification response already processed
};

export const emptyData = (): Data => ({ settings: null, checkins: {}, affirmations: [], affirmDone: {}, beliefs: {} });

export const defaultSettings = (today: string): Settings => ({
  from: '07:00', until: '22:00', everyMin: 60, affirmAt: '08:00', beliefAt: '21:30',
  dailyAt: '22:00', weeklyAt: '22:00', monthlyAt: '22:00', theme: 'system', startDate: today,
});

export const GOLDEN = 80;
export const CHALLENGE_DAYS = 30;

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Noon avoids DST edge cases when stepping whole days.
export const keyToDate = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (k: string, n: number) => { const d = keyToDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
export const daysBetween = (a: string, b: string) => Math.round((keyToDate(b).getTime() - keyToDate(a).getTime()) / 86400000);
export const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const fromMin = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const nowMin = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function fmtTime(t: string) {
  const m = toMin(t); const h = Math.floor(m / 60); const mm = m % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(mm)} ${h < 12 ? 'AM' : 'PM'}`;
}
export function fmtHour(t: string) {
  const m = toMin(t); const h = Math.floor(m / 60); const mm = m % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mm ? `${h12}:${pad(mm)} ${h < 12 ? 'AM' : 'PM'}` : `${h12} ${h < 12 ? 'AM' : 'PM'}`;
}

export function slots(s: Pick<Settings, 'from' | 'until' | 'everyMin'>): string[] {
  const out: string[] = [];
  const step = Math.max(15, s.everyMin);
  for (let m = toMin(s.from); m <= toMin(s.until); m += step) out.push(fromMin(m));
  return out;
}

export const ratioOf = (pos: number, neg: number) => (pos + neg ? Math.round((pos * 100) / (pos + neg)) : null);

export type DayStats = {
  key: string; pos: number; neg: number; missed: number; total: number;
  ratio: number | null; golden: boolean; affirm: boolean; belief: boolean; practised: boolean;
  cells: { time: string; mood: Mood | 'missed' | 'later' }[];
};

export function dayStats(data: Data, key: string, now: Date): DayStats {
  const s = data.settings!;
  const today = dayKey(now);
  const answers = data.checkins[key] ?? {};
  const paused = s.pausedOn === key;
  // Show the configured slots plus any answers logged at times no longer configured.
  const times = Array.from(new Set([...slots(s), ...Object.keys(answers)])).sort();
  let pos = 0, neg = 0, missed = 0;
  const cells = times.map((time) => {
    const mood = answers[time];
    if (mood === 'pos') pos++;
    if (mood === 'neg') neg++;
    if (mood) return { time, mood };
    const past = key < today || (key === today && toMin(time) <= nowMin(now));
    const counts = past && !paused && key >= s.startDate;
    if (counts) missed++;
    return { time, mood: counts ? ('missed' as const) : ('later' as const) };
  });
  const ratio = ratioOf(pos, neg);
  const affirm = !!data.affirmDone[key];
  const belief = !!data.beliefs[key];
  return {
    key, pos, neg, missed, total: times.length, ratio, golden: ratio !== null && ratio >= GOLDEN,
    affirm, belief, practised: affirm && belief, cells,
  };
}

export type RangeStats = {
  days: DayStats[]; ratio: number | null; goldenDays: number; trackedDays: number;
  practisedDays: number; answered: number; asked: number; toughest: string | null;
  best: DayStats | null; beliefs: (Belief & { key: string })[];
};

export function rangeStats(data: Data, keys: string[], now: Date): RangeStats {
  const today = dayKey(now);
  const start = data.settings!.startDate;
  const live = keys.filter((k) => k <= today && k >= start);
  const days = keys.map((k) => dayStats(data, k, now));
  const liveDays = days.filter((d) => live.includes(d.key));
  let pos = 0, neg = 0, missed = 0;
  const negByHour: Record<number, number> = {};
  for (const d of liveDays) {
    pos += d.pos; neg += d.neg; missed += d.missed;
    for (const c of d.cells) if (c.mood === 'neg') { const h = Math.floor(toMin(c.time) / 60); negByHour[h] = (negByHour[h] ?? 0) + 1; }
  }
  // Toughest two-hour window by number of negatives.
  let toughest: string | null = null, worst = 0;
  for (let h = 0; h < 24; h++) {
    const n = (negByHour[h] ?? 0) + (negByHour[h + 1] ?? 0);
    if (n > worst) { worst = n; toughest = `${fmtHour(fromMin(h * 60))}–${fmtHour(fromMin(((h + 2) % 24) * 60))}`; }
  }
  const tracked = liveDays.filter((d) => d.ratio !== null);
  const best = tracked.reduce<DayStats | null>((b, d) => (!b || (d.ratio ?? 0) > (b.ratio ?? 0) ? d : b), null);
  return {
    days, ratio: ratioOf(pos, neg), goldenDays: tracked.filter((d) => d.golden).length, trackedDays: tracked.length,
    practisedDays: liveDays.filter((d) => d.practised).length, answered: pos + neg, asked: pos + neg + missed,
    toughest, best,
    beliefs: live.filter((k) => data.beliefs[k]).map((k) => ({ ...data.beliefs[k], key: k })),
  };
}

export function weekKeys(now: Date): string[] {
  const today = dayKey(now);
  const monday = addDays(today, -((now.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function monthKeys(now: Date): string[] {
  const first = new Date(now.getFullYear(), now.getMonth(), 1, 12);
  const n = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => dayKey(new Date(first.getFullYear(), first.getMonth(), i + 1, 12)));
}

export function challenge(data: Data, now: Date) {
  const today = dayKey(now);
  const start = data.settings!.startDate;
  const day = Math.min(CHALLENGE_DAYS, daysBetween(start, today) + 1);
  let practised = 0;
  for (let i = 0; i < day; i++) if (dayStats(data, addDays(start, i), now).practised) practised++;
  return { day, practised, done: daysBetween(start, today) + 1 > CHALLENGE_DAYS };
}

// The most recent slot whose window is still open and unanswered, for answering inside the app.
export function pendingSlot(data: Data, now: Date): string | null {
  const s = data.settings!;
  const key = dayKey(now);
  if (s.pausedOn === key) return null;
  const n = nowMin(now);
  const open = slots(s).filter((t) => toMin(t) <= n && n < toMin(t) + s.everyMin);
  const t = open[open.length - 1];
  return t && !data.checkins[key]?.[t] ? t : null;
}

export function toCsv(data: Data): string {
  const rows = ['date,type,time,value'];
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  for (const day of Object.keys(data.checkins).sort())
    for (const t of Object.keys(data.checkins[day]).sort()) rows.push(`${day},checkin,${t},${data.checkins[day][t] === 'pos' ? 'positive' : 'negative'}`);
  for (const day of Object.keys(data.affirmDone).sort()) rows.push(`${day},affirmations,${data.affirmDone[day].slice(11, 16)},done`);
  for (const day of Object.keys(data.beliefs).sort()) {
    const b = data.beliefs[day];
    rows.push(`${day},belief,,${q(`felt ${b.felt} because ${b.because} -> ${b.rewrite}`)}`);
  }
  return rows.join('\n');
}
