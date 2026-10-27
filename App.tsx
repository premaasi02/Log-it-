import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, AppState, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share,
  Switch, Text, TextInput, useColorScheme, View, ViewStyle,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as N from 'expo-notifications';
import Svg, { Circle } from 'react-native-svg';
import {
  challenge, CHALLENGE_DAYS, Data, dayKey, dayStats, DayStats, defaultSettings, emptyData, fmtHour, fmtTime,
  keyToDate, Mood, monthKeys, nowMin, pendingSlot, rangeStats, Settings, slots, toCsv, toMin, weekKeys,
} from './src/logic';
import { reschedule, setupNotifications } from './src/notify';

const STORE = 'golden-ratio:v1';

const LIGHT = {
  bg: '#FFFFFF', surface: '#F7F7F5', seg: '#F1F1EF', segOn: '#FFFFFF', text: '#37352F', muted: '#6F6E69',
  line: '#EAEAE8', faint: '#A5A4A0', gold: '#C8930A', goldText: '#8A6200', goldBg: '#FBF3DB', neg: '#5B6B82',
  below: '#C9C8C4', btn: '#37352F', btnText: '#FFFFFF', onGold: '#37352F',
};
const DARK: typeof LIGHT = {
  bg: '#191919', surface: '#232323', seg: '#262626', segOn: '#3A3A3A', text: '#E8E7E4', muted: '#A3A29E',
  line: '#2E2E2E', faint: '#6B6A67', gold: '#E0AE2E', goldText: '#E8B84A', goldBg: '#3A3220', neg: '#8796AD',
  below: '#4A4A48', btn: '#E8E7E4', btnText: '#191919', onGold: '#191919',
};
type C = typeof LIGHT;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (k: string) => { const d = keyToDate(k); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const shortDate = (k: string) => { const d = keyToDate(k); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
const localStamp = (d: Date) => `${dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

type Overlay = null | { kind: 'affirm' } | { kind: 'belief' } | { kind: 'lift'; time: string } | { kind: 'ask'; day: string; time: string };
type Tab = 'today' | 'insights' | 'settings';
type InsTab = 'day' | 'week' | 'month';

export default function App() {
  return <SafeAreaProvider><Main /></SafeAreaProvider>;
}

function Main() {
  const [data, setData] = useState<Data | null>(null);
  const [now, setNow] = useState(new Date());
  const [active, setActive] = useState(0);
  const [tab, setTab] = useState<Tab>('today');
  const [insTab, setInsTab] = useState<InsTab>('day');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const system = useColorScheme();
  const response = N.useLastNotificationResponse();

  useEffect(() => {
    AsyncStorage.getItem(STORE)
      .then((s) => setData(s ? { ...emptyData(), ...JSON.parse(s) } : emptyData()))
      .catch(() => setData(emptyData()));
  }, []);

  const update = useCallback((fn: (d: Data) => Data) => {
    setData((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      AsyncStorage.setItem(STORE, JSON.stringify(next)).catch(() => Alert.alert('Could not save', 'Your last change may not be kept.'));
      return next;
    });
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') { setNow(new Date()); setActive((n) => n + 1); } });
    return () => { clearInterval(t); sub.remove(); };
  }, []);

  // Top up scheduled notifications whenever settings change or the app comes back to the front.
  const settingsJson = JSON.stringify(data?.settings ?? null);
  useEffect(() => {
    const s = data?.settings;
    if (!s) return;
    const t = setTimeout(() => {
      setupNotifications(false).then((ok) => (ok ? reschedule(s) : undefined)).catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  }, [settingsJson, active]);

  const record = useCallback((day: string, time: string, mood: Mood) => {
    update((d) => ({ ...d, checkins: { ...d.checkins, [day]: { ...(d.checkins[day] ?? {}), [time]: mood } } }));
  }, [update]);

  // Handle a tap on a notification or one of its buttons, once.
  const loaded = !!data;
  useEffect(() => {
    if (!data || !response) return;
    const id = `${response.notification.request.identifier}:${response.actionIdentifier}`;
    if (data.handledResponse === id) return;
    update((d) => ({ ...d, handledResponse: id }));
    N.clearLastNotificationResponseAsync().catch(() => {});
    const c = (response.notification.request.content.data ?? {}) as Record<string, string>;
    const a = response.actionIdentifier;
    if (c.type === 'checkin' && c.day && c.time) {
      if (a === 'pos') { record(c.day, c.time, 'pos'); setOverlay(null); setTab('today'); }
      else if (a === 'neg') { record(c.day, c.time, 'neg'); setOverlay({ kind: 'lift', time: c.time }); }
      else setOverlay({ kind: 'ask', day: c.day, time: c.time });
    } else if (c.type === 'affirm') setOverlay({ kind: 'affirm' });
    else if (c.type === 'belief') setOverlay({ kind: 'belief' });
    else if (c.type === 'insights') { setOverlay(null); setTab('insights'); setInsTab((c.tab as InsTab) ?? 'day'); }
  }, [response, loaded]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (overlay) { setOverlay(null); return true; }
      if (tab !== 'today') { setTab('today'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [overlay, tab]);

  const scheme = !data?.settings || data.settings.theme === 'system' ? (system ?? 'light') : data.settings.theme;
  const c = scheme === 'dark' ? DARK : LIGHT;

  if (!data) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  let body: React.ReactNode;
  if (!data.settings) {
    body = <Setup c={c} onStart={async (s) => {
      const ok = await setupNotifications(true);
      update((d) => ({ ...d, settings: s }));
      if (!ok) Alert.alert('Notifications are off', "The app can't remind you without them. You can turn them on in your phone's settings.");
    }} />;
  } else if (overlay?.kind === 'affirm') body = <Affirm c={c} data={data} now={now} update={update} close={() => setOverlay(null)} />;
  else if (overlay?.kind === 'belief') body = <BeliefScreen c={c} data={data} now={now} update={update} close={() => setOverlay(null)} />;
  else if (overlay?.kind === 'lift') body = <Lift c={c} data={data} now={now} time={overlay.time} close={() => { setOverlay(null); setTab('today'); }} />;
  else if (overlay?.kind === 'ask') body = <Ask c={c} time={overlay.time} answer={(m) => {
    record(overlay.day, overlay.time, m);
    setOverlay(m === 'neg' ? { kind: 'lift', time: overlay.time } : null);
  }} close={() => setOverlay(null)} />;
  else {
    body = (
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          {tab === 'today' && <Today c={c} data={data} now={now} record={record} open={setOverlay} />}
          {tab === 'insights' && <Insights c={c} data={data} now={now} tab={insTab} setTab={setInsTab} />}
          {tab === 'settings' && <SettingsScreen c={c} data={data} now={now} update={update} />}
        </View>
        <TabBar c={c} tab={tab} setTab={setTab} />
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top', 'bottom']}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>{body}</KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/* ---------- small building blocks ---------- */

function Page({ c, children }: { c: C; children: React.ReactNode }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ padding: 24, paddingTop: 28, gap: 24, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}
const H1 = ({ c, children }: { c: C; children: React.ReactNode }) => <Text style={{ fontSize: 32, fontWeight: '700', color: c.text }}>{children}</Text>;
const Muted = ({ c, children, size = 14 }: { c: C; children: React.ReactNode; size?: number }) => <Text style={{ fontSize: size, color: c.muted, lineHeight: size * 1.45 }}>{children}</Text>;
const Label = ({ c, children }: { c: C; children: React.ReactNode }) => <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted, paddingBottom: 6 }}>{children}</Text>;

function Btn({ c, title, onPress, disabled }: { c: C; title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ height: 52, borderRadius: 10, backgroundColor: c.btn, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.8 : 1 })}>
      <Text style={{ color: c.btnText, fontSize: 17, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

function Back({ c, onPress }: { c: C; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back to Today" onPress={onPress} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <Text style={{ fontSize: 15, color: c.muted }}>‹  Today</Text>
    </Pressable>
  );
}

function Rows({ c, children }: { c: C; children: React.ReactNode }) {
  return <View style={{ borderBottomWidth: 1, borderColor: c.line }}>{children}</View>;
}
function Row({ c, label, children, onPress }: { c: C; label: string; children?: React.ReactNode; onPress?: () => void }) {
  const inner = (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 50, borderTopWidth: 1, borderColor: c.line, gap: 12 }}>
      <Text style={{ fontSize: 16, color: c.text, flexShrink: 1 }}>{label}</Text>
      {children}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{inner}</Pressable> : inner;
}

function Pill({ c, title, onPress, on }: { c: C; title: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={{ backgroundColor: on === false ? 'transparent' : c.seg, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: on === false ? c.line : c.seg }}>
      <Text style={{ fontSize: 16, color: on === false ? c.muted : c.text, fontWeight: on ? '600' : '400' }}>{title}</Text>
    </Pressable>
  );
}

function TimeRow({ c, label, value, onChange }: { c: C; label: string; value: string; onChange: (t: string) => void }) {
  const [show, setShow] = useState(false);
  const m = toMin(value);
  return (
    <Row c={c} label={label}>
      <Pill c={c} title={fmtTime(value)} onPress={() => setShow(true)} />
      {show && (
        <DateTimePicker value={new Date(2000, 0, 1, Math.floor(m / 60), m % 60)} mode="time" is24Hour={false}
          onChange={(e, d) => {
            setShow(false);
            if (e.type === 'set' && d) onChange(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
          }} />
      )}
    </Row>
  );
}

const EVERY = [[30, '30 min'], [60, '1 hour'], [120, '2 hours'], [180, '3 hours']] as const;
function EveryRow({ c, value, onChange }: { c: C; value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingVertical: 10, gap: 8 }}>
      <Text style={{ fontSize: 16, color: c.text }}>Ask me every</Text>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {EVERY.map(([n, t]) => <Pill key={n} c={c} title={t} on={value === n} onPress={() => onChange(n)} />)}
      </View>
    </View>
  );
}

function Seg<T extends string>({ c, value, options, onChange }: { c: C; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: c.seg, borderRadius: 8, padding: 2, gap: 2 }}>
      {options.map(([v, t]) => (
        <Pressable key={v} accessibilityRole="tab" accessibilityState={{ selected: v === value }} onPress={() => onChange(v)}
          style={{ flex: 1, height: 36, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: v === value ? c.segOn : 'transparent' }}>
          <Text style={{ fontSize: 15, color: v === value ? c.text : c.muted, fontWeight: v === value ? '600' : '400' }}>{t}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Ring({ c, ratio, size = 96, bg }: { c: C; ratio: number | null; size?: number; bg: string }) {
  const sw = 11, r = (size - sw) / 2, len = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }} accessible accessibilityLabel={ratio === null ? 'No check-ins yet' : `${ratio} percent positive`}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={ratio === null ? c.line : c.neg} strokeWidth={sw} fill={bg} />
        {ratio !== null && ratio > 0 && (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.gold} strokeWidth={sw} fill="none"
            strokeDasharray={`${(len * ratio) / 100} ${len}`} rotation={-90} origin={`${size / 2}, ${size / 2}`} />
        )}
      </Svg>
      <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 22, fontWeight: '700', color: c.text }}>{ratio === null ? '–' : `${ratio}%`}</Text>
      </View>
    </View>
  );
}

function Check({ c, on }: { c: C; on: boolean }) {
  return (
    <View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: on ? 0 : 1.5, borderColor: c.faint, backgroundColor: on ? c.text : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {on && <Text style={{ color: c.bg, fontSize: 13, fontWeight: '800' }}>✓</Text>}
    </View>
  );
}

function Swatch({ c, color, dashed }: { c: C; color?: string; dashed?: boolean }) {
  return <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color, borderWidth: dashed ? 1.5 : 0, borderStyle: 'dashed', borderColor: c.below }} />;
}

function Cells({ c, stats, columns, height }: { c: C; stats: DayStats; columns: number; height: number }) {
  const w = `${100 / columns}%` as const;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 }}>
      {stats.cells.map((cell) => {
        const box: ViewStyle = { height, borderRadius: 6 };
        if (cell.mood === 'pos') box.backgroundColor = c.gold;
        else if (cell.mood === 'neg') box.backgroundColor = c.neg;
        else if (cell.mood === 'missed') Object.assign(box, { borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.below });
        else box.backgroundColor = c.surface;
        const label = cell.mood === 'pos' ? 'positive' : cell.mood === 'neg' ? 'negative' : cell.mood === 'missed' ? 'missed' : 'not yet';
        return (
          <View key={cell.time} style={{ width: w, padding: 3, gap: 4, alignItems: 'center' }} accessible accessibilityLabel={`${fmtHour(cell.time)}, ${label}`}>
            <View style={[box, { width: '100%' }]} />
            <Text style={{ fontSize: 11, color: c.muted }}>{fmtHour(cell.time).replace(/ (AM|PM)/, '')}</Text>
          </View>
        );
      })}
    </View>
  );
}

function Legend({ c }: { c: C }) {
  return (
    <View style={{ flexDirection: 'row', gap: 16, paddingTop: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Swatch c={c} color={c.gold} /><Muted c={c} size={12}>Positive</Muted></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Swatch c={c} color={c.neg} /><Muted c={c} size={12}>Negative</Muted></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Swatch c={c} dashed /><Muted c={c} size={12}>Missed</Muted></View>
    </View>
  );
}

function TabBar({ c, tab, setTab }: { c: C; tab: Tab; setTab: (t: Tab) => void }) {
  const items: [Tab, string, string][] = [['today', 'Today', '☀'], ['insights', 'Insights', '▮'], ['settings', 'Settings', '⚙']];
  return (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.bg, paddingTop: 6, paddingBottom: 4 }}>
      {items.map(([t, label, icon]) => (
        <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: t === tab }} accessibilityLabel={label} onPress={() => setTab(t)}
          style={{ flex: 1, alignItems: 'center', minHeight: 48, justifyContent: 'center', gap: 2 }}>
          <Text style={{ fontSize: 18, color: t === tab ? c.text : c.faint }} aria-hidden>{icon}</Text>
          <Text style={{ fontSize: 11, color: t === tab ? c.text : c.muted, fontWeight: t === tab ? '600' : '400' }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const nextSlot = (s: Settings, now: Date) => slots(s).find((t) => toMin(t) > nowMin(now));

/* ---------- screens ---------- */

function Setup({ c, onStart }: { c: C; onStart: (s: Settings) => void }) {
  const [s, setS] = useState(() => defaultSettings(dayKey(new Date())));
  const set = (patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch }));
  const valid = toMin(s.from) < toMin(s.until);
  return (
    <Page c={c}>
      <View style={{ gap: 14, paddingTop: 16 }}>
        <Ring c={c} ratio={80} size={44} bg={c.bg} />
        <Text style={{ fontSize: 30, lineHeight: 35, fontWeight: '700', color: c.text }}>Feel good 80% of the day. Let your manifestations work.</Text>
        <Muted c={c} size={16}>The app checks in with you through the day and keeps an honest log. Set it up once; you can change any of this later.</Muted>
      </View>
      <View>
        <Label c={c}>CHECK-INS</Label>
        <TimeRow c={c} label="Start asking at" value={s.from} onChange={(from) => set({ from })} />
        <TimeRow c={c} label="Stop asking at" value={s.until} onChange={(until) => set({ until })} />
        <EveryRow c={c} value={s.everyMin} onChange={(everyMin) => set({ everyMin })} />
        <Muted c={c} size={13}>{valid ? `${slots(s).length} check-ins a day` : 'Stop time must be after start time'}</Muted>
      </View>
      <View>
        <Label c={c}>DAILY REMINDERS</Label>
        <Rows c={c}>
          <TimeRow c={c} label="Affirmations" value={s.affirmAt} onChange={(affirmAt) => set({ affirmAt })} />
          <TimeRow c={c} label="Limiting belief" value={s.beliefAt} onChange={(beliefAt) => set({ beliefAt })} />
        </Rows>
      </View>
      <View style={{ marginTop: 'auto', gap: 12 }}>
        <Btn c={c} title="Start my 30 days" disabled={!valid} onPress={() => onStart({ ...s, startDate: dayKey(new Date()) })} />
        <Text style={{ textAlign: 'center', fontSize: 13, color: c.muted }}>Everything stays on this phone. No account needed.</Text>
      </View>
    </Page>
  );
}

function Today({ c, data, now, record, open }: { c: C; data: Data; now: Date; record: (d: string, t: string, m: Mood) => void; open: (o: Overlay) => void }) {
  const s = data.settings!;
  const today = dayKey(now);
  const st = dayStats(data, today, now);
  const ch = challenge(data, now);
  const pending = pendingSlot(data, now);
  const next = nextSlot(s, now);
  const paused = s.pausedOn === today;
  const answered = st.pos + st.neg;
  return (
    <Page c={c}>
      <View style={{ gap: 4 }}>
        <Muted c={c}>{longDate(today)}</Muted>
        <H1 c={c}>Today</H1>
        <Muted c={c}>{ch.done ? `30-day challenge complete · ${ch.practised} of ${CHALLENGE_DAYS} days practised` : `Day ${ch.day} of ${CHALLENGE_DAYS} · ${ch.practised} of ${ch.day} days practised`}</Muted>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20, padding: 18, backgroundColor: c.surface, borderRadius: 12 }}>
        <Ring c={c} ratio={st.ratio} bg={c.surface} />
        <View style={{ gap: 6, flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: st.golden ? c.goldText : c.muted }}>
            {st.ratio === null ? 'NO CHECK-INS YET' : st.golden ? 'GOLDEN SO FAR' : 'BELOW 80% SO FAR'}
          </Text>
          <Text style={{ fontSize: 16, color: c.text }}>{st.pos} positive · {st.neg} negative</Text>
          <Muted c={c}>{paused ? 'Check-ins paused today' : `${answered} of ${st.total} check-ins${next ? ` · next at ${fmtHour(next)}` : ''}`}</Muted>
        </View>
      </View>

      {pending && (
        <View style={{ gap: 12, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: c.line }}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.text }}>{fmtHour(pending)} check-in</Text>
            <Muted c={c} size={15}>How are you feeling right now?</Muted>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <MoodBtn c={c} mood="pos" onPress={() => record(today, pending, 'pos')} />
            <MoodBtn c={c} mood="neg" onPress={() => { record(today, pending, 'neg'); open({ kind: 'lift', time: pending }); }} />
          </View>
        </View>
      )}

      <View>
        <Label c={c}>TODAY'S PRACTICE</Label>
        <Rows c={c}>
          <PracticeRow c={c} done={st.affirm} title="Affirmations" sub={st.affirm ? `Felt first, then affirmed · ${fmtTime(data.affirmDone[today].slice(11, 16))}` : `Feel first, then affirm · reminder at ${fmtTime(s.affirmAt)}`} onPress={() => open({ kind: 'affirm' })} />
          <PracticeRow c={c} done={st.belief} title={st.belief ? 'Limiting belief' : "Find today's limiting belief"} sub={st.belief ? data.beliefs[today].rewrite : `Reminder at ${fmtTime(s.beliefAt)}`} onPress={() => open({ kind: 'belief' })} />
        </Rows>
      </View>

      <View style={{ gap: 8 }}>
        <Label c={c}>TODAY'S LOG</Label>
        <Cells c={c} stats={st} columns={8} height={28} />
        <Legend c={c} />
      </View>
    </Page>
  );
}

function MoodBtn({ c, mood, onPress }: { c: C; mood: Mood; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 10, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: mood === 'pos' ? c.gold : c.neg }} />
      <Text style={{ fontSize: 16, color: c.text, fontWeight: '600' }}>{mood === 'pos' ? 'Positive' : 'Negative'}</Text>
    </Pressable>
  );
}

function PracticeRow({ c, done, title, sub, onPress }: { c: C; done: boolean; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: 1, borderColor: c.line }}>
      <Check c={c} on={done} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 16, color: done ? c.muted : c.text, textDecorationLine: done ? 'line-through' : 'none' }}>{title}</Text>
        <Text style={{ fontSize: 13, color: c.muted }} numberOfLines={1}>{sub}</Text>
      </View>
      <Text style={{ color: c.faint, fontSize: 18 }}>›</Text>
    </Pressable>
  );
}

function Ask({ c, time, answer, close }: { c: C; time: string; answer: (m: Mood) => void; close: () => void }) {
  return (
    <Page c={c}>
      <Back c={c} onPress={close} />
      <View style={{ gap: 8 }}>
        <H1 c={c}>{fmtHour(time)} check-in</H1>
        <Muted c={c} size={16}>How are you feeling right now?</Muted>
      </View>
      <View style={{ gap: 10 }}>
        <MoodBtn c={c} mood="pos" onPress={() => answer('pos')} />
        <MoodBtn c={c} mood="neg" onPress={() => answer('neg')} />
      </View>
    </Page>
  );
}

const LIFTS: [string, string][] = [
  ['Watch something that makes you laugh', 'A funny clip on YouTube, a baby giggling'],
  ['Go for a short walk', 'Ten minutes outside is enough'],
  ['Play a song you love', 'Loud, and sing along if you can'],
  ['Call someone you like', 'A friend, a parent, your partner'],
  ['Move your body', 'Jump, stretch, dance for a minute'],
];

function Lift({ c, data, now, time, close }: { c: C; data: Data; now: Date; time: string; close: () => void }) {
  const next = nextSlot(data.settings!, now);
  return (
    <Page c={c}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.neg }} />
        <Muted c={c}>Logged · Negative · {fmtHour(time)}</Muted>
      </View>
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 30, fontWeight: '700', color: c.text }}>That's okay. Let's lift it.</Text>
        <Muted c={c} size={16}>{`Pick one thing and do it for a few minutes.${next ? ` Your next check-in is at ${fmtHour(next)}.` : ''}`}</Muted>
      </View>
      <Rows c={c}>
        {LIFTS.map(([t, sub]) => (
          <View key={t} style={{ paddingVertical: 14, borderTopWidth: 1, borderColor: c.line, gap: 2 }}>
            <Text style={{ fontSize: 16, color: c.text }}>{t}</Text>
            <Text style={{ fontSize: 13, color: c.muted }}>{sub}</Text>
          </View>
        ))}
      </Rows>
      <View style={{ marginTop: 'auto' }}><Btn c={c} title="Got it" onPress={close} /></View>
    </Page>
  );
}

function Affirm({ c, data, now, update, close }: { c: C; data: Data; now: Date; update: (fn: (d: Data) => Data) => void; close: () => void }) {
  const today = dayKey(now);
  const [felt, setFelt] = useState(!!data.affirmDone[today]);
  const [draft, setDraft] = useState('');
  const add = () => {
    const t = draft.trim();
    if (!t) return;
    update((d) => ({ ...d, affirmations: d.affirmations.includes(t) ? d.affirmations : [...d.affirmations, t] }));
    setDraft('');
  };
  const remove = (t: string) => Alert.alert('Remove this affirmation?', t, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => update((d) => ({ ...d, affirmations: d.affirmations.filter((a) => a !== t) })) },
  ]);
  return (
    <Page c={c}>
      <Back c={c} onPress={close} />
      <H1 c={c}>Affirmations</H1>
      <View style={{ gap: 10, padding: 16, backgroundColor: c.surface, borderRadius: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>STEP 1 · FEEL FIRST</Text>
          {felt && <Text style={{ fontSize: 13, fontWeight: '600', color: c.goldText }}>✓ Felt it</Text>}
        </View>
        <Text style={{ fontSize: 15, lineHeight: 22, color: c.text }}>Before you read anything, get the feeling. Play music that makes you feel powerful, watch something that makes you smile, or move a little.</Text>
        {!felt && <Btn c={c} title="I feel it" onPress={() => setFelt(true)} />}
      </View>
      {felt && (
        <View>
          <Label c={c}>STEP 2 · SAY THEM ALOUD, WITH THAT FEELING</Label>
          {data.affirmations.length === 0 && <Muted c={c}>Add your first affirmation below. Write it as if it's already true.</Muted>}
          {data.affirmations.map((a) => (
            <Pressable key={a} onLongPress={() => remove(a)} accessibilityHint="Long press to remove" style={{ paddingVertical: 14, borderTopWidth: 1, borderColor: c.line }}>
              <Text style={{ fontSize: 18, lineHeight: 25, color: c.text }}>{a}</Text>
            </Pressable>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: c.line, paddingTop: 8 }}>
            <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={add} placeholder="+ Add an affirmation" placeholderTextColor={c.muted}
              accessibilityLabel="New affirmation" returnKeyType="done" style={{ flex: 1, fontSize: 16, color: c.text, minHeight: 44 }} />
            {!!draft.trim() && <Pill c={c} title="Add" onPress={add} />}
          </View>
          {data.affirmations.length > 0 && <Muted c={c} size={12}>Long-press an affirmation to remove it.</Muted>}
        </View>
      )}
      {felt && (
        <View style={{ marginTop: 'auto' }}>
          <Btn c={c} title="Done, I said them" disabled={!data.affirmations.length}
            onPress={() => { update((d) => ({ ...d, affirmDone: { ...d.affirmDone, [today]: localStamp(new Date()) } })); close(); }} />
        </View>
      )}
    </Page>
  );
}

function BeliefScreen({ c, data, now, update, close }: { c: C; data: Data; now: Date; update: (fn: (d: Data) => Data) => void; close: () => void }) {
  const today = dayKey(now);
  const prev = data.beliefs[today];
  const [felt, setFelt] = useState(prev?.felt ?? '');
  const [because, setBecause] = useState(prev?.because ?? '');
  const [rewrite, setRewrite] = useState(prev?.rewrite ?? '');
  const [addIt, setAddIt] = useState(true);
  const input = { fontSize: 20, color: c.text, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 6, lineHeight: 27 } as const;
  const ok = !!because.trim() && !!rewrite.trim();
  return (
    <Page c={c}>
      <Back c={c} onPress={close} />
      <View style={{ gap: 6 }}>
        <H1 c={c}>Limiting belief</H1>
        <Muted c={c} size={15}>Think of one negative feeling from today. Whatever comes after "because" is the belief holding you back.</Muted>
      </View>
      <View style={{ gap: 14 }}>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>TODAY I FELT</Text>
          <TextInput value={felt} onChangeText={setFelt} placeholder="sad, anxious, ignored…" placeholderTextColor={c.faint} accessibilityLabel="Today I felt"
            style={[input, { paddingHorizontal: 0, borderRadius: 0, borderBottomWidth: 1, borderColor: c.line }]} />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>BECAUSE</Text>
          <TextInput value={because} onChangeText={setBecause} multiline placeholder="nobody notices my work" placeholderTextColor={c.faint} accessibilityLabel="Because"
            style={[input, { backgroundColor: c.goldBg, minHeight: 70, textAlignVertical: 'top' }]} />
          {!!because.trim() && <Text style={{ fontSize: 13, fontWeight: '600', color: c.goldText }}>This is your limiting belief.</Text>}
        </View>
      </View>
      <View style={{ gap: 6, paddingTop: 18, borderTopWidth: 1, borderColor: c.line }}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>REWRITE IT AS A POWERFUL BELIEF</Text>
        <TextInput value={rewrite} onChangeText={setRewrite} multiline placeholder="My work matters and the right people notice it." placeholderTextColor={c.faint}
          accessibilityLabel="Powerful belief" style={[input, { backgroundColor: c.surface, minHeight: 70, textAlignVertical: 'top' }]} />
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: addIt }} onPress={() => setAddIt(!addIt)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
          <Check c={c} on={addIt} />
          <Text style={{ fontSize: 15, color: c.text }}>Add to my affirmations</Text>
        </Pressable>
      </View>
      <View style={{ marginTop: 'auto' }}>
        <Btn c={c} title="Save" disabled={!ok} onPress={() => {
          const b = { felt: felt.trim(), because: because.trim(), rewrite: rewrite.trim(), at: localStamp(new Date()) };
          update((d) => ({
            ...d, beliefs: { ...d.beliefs, [today]: b },
            affirmations: addIt && !d.affirmations.includes(b.rewrite) ? [...d.affirmations, b.rewrite] : d.affirmations,
          }));
          close();
        }} />
      </View>
    </Page>
  );
}

/* ---------- insights ---------- */

function Big({ c, value, badge, note }: { c: C; value: number | null; badge?: boolean; note?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
      <Text style={{ fontSize: 48, fontWeight: '700', color: c.text }}>{value === null ? '–' : `${value}%`}</Text>
      {badge && <Text style={{ fontSize: 13, fontWeight: '600', color: c.goldText, backgroundColor: c.goldBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, overflow: 'hidden' }}>GOLDEN</Text>}
      {!!note && <Muted c={c} size={15}>{note}</Muted>}
    </View>
  );
}

function Tiles({ c, items }: { c: C; items: [string, string][] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
      {items.map(([v, l]) => (
        <View key={l} style={{ width: '50%', padding: 4 }}>
          <View style={{ padding: 12, backgroundColor: c.surface, borderRadius: 10, gap: 2 }}>
            <Text style={{ fontSize: 22, fontWeight: '700', color: c.text }}>{v}</Text>
            <Text style={{ fontSize: 13, color: c.muted }}>{l}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function BeliefList({ c, beliefs, title }: { c: C; beliefs: { because: string; rewrite: string; key: string }[]; title: string }) {
  if (!beliefs.length) return null;
  return (
    <View>
      <Label c={c}>{title} · {beliefs.length}</Label>
      {beliefs.slice().reverse().map((b) => (
        <View key={b.key} style={{ paddingVertical: 10, borderTopWidth: 1, borderColor: c.line, gap: 2 }}>
          <Text style={{ fontSize: 15, color: c.muted, textDecorationLine: 'line-through' }}>{b.because}</Text>
          <Text style={{ fontSize: 15, color: c.text }}>{b.rewrite}</Text>
        </View>
      ))}
    </View>
  );
}

const gap80 = (r: number | null) => (r === null ? undefined : r >= 80 ? 'golden' : `${80 - r}% below golden`);

function Insights({ c, data, now, tab, setTab }: { c: C; data: Data; now: Date; tab: InsTab; setTab: (t: InsTab) => void }) {
  return (
    <Page c={c}>
      <H1 c={c}>Insights</H1>
      <Seg c={c} value={tab} onChange={setTab} options={[['day', 'Day'], ['week', 'Week'], ['month', 'Month']]} />
      {tab === 'day' && <DayView c={c} data={data} now={now} />}
      {tab === 'week' && <WeekView c={c} data={data} now={now} />}
      {tab === 'month' && <MonthView c={c} data={data} now={now} />}
    </Page>
  );
}

function DayView({ c, data, now }: { c: C; data: Data; now: Date }) {
  const today = dayKey(now);
  const st = dayStats(data, today, now);
  const ch = challenge(data, now);
  const b = data.beliefs[today];
  return (
    <View style={{ gap: 22 }}>
      <View style={{ gap: 4 }}>
        <Muted c={c}>{longDate(today)}</Muted>
        <Big c={c} value={st.ratio} badge={st.golden} />
        <Muted c={c} size={15}>{st.pos} positive · {st.neg} negative · {st.missed} missed</Muted>
      </View>
      <View style={{ gap: 8 }}>
        <Label c={c}>HOUR BY HOUR</Label>
        <Cells c={c} stats={st} columns={8} height={34} />
      </View>
      <Rows c={c}>
        <Row c={c} label="Affirmations"><Muted c={c} size={15}>{st.affirm ? `Done · ${fmtTime(data.affirmDone[today].slice(11, 16))}` : 'Not yet'}</Muted></Row>
        <Row c={c} label="Limiting belief"><Muted c={c} size={15}>{b ? `Done · ${fmtTime(b.at.slice(11, 16))}` : 'Not yet'}</Muted></Row>
        <Row c={c} label="30-day challenge"><Muted c={c} size={15}>{`Day ${ch.day}${st.practised ? ' practised' : ''}`}</Muted></Row>
      </Rows>
      {b && (
        <View style={{ gap: 6, padding: 14, backgroundColor: c.surface, borderRadius: 10 }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>TODAY'S BELIEF</Text>
          <Text style={{ fontSize: 15, color: c.muted, textDecorationLine: 'line-through' }}>{b.because}</Text>
          <Text style={{ fontSize: 15, color: c.text }}>{b.rewrite}</Text>
        </View>
      )}
    </View>
  );
}

function WeekView({ c, data, now }: { c: C; data: Data; now: Date }) {
  const keys = weekKeys(now);
  const r = rangeStats(data, keys, now);
  const H = 150;
  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 4 }}>
        <Muted c={c}>{`${shortDate(keys[0])} – ${shortDate(keys[6])}`}</Muted>
        <Big c={c} value={r.ratio} note={gap80(r.ratio)} />
      </View>
      <View>
        <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}
          accessible accessibilityLabel={`Daily ratio: ${r.days.map((d, i) => `${DAYS[(i + 1) % 7]} ${d.ratio ?? 'no data'}`).join(', ')}`}>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: H * 0.8, borderTopWidth: 1.5, borderColor: c.gold }} />
          <Text style={{ position: 'absolute', right: 0, bottom: H * 0.8 + 3, fontSize: 11, fontWeight: '600', color: c.goldText }}>80%</Text>
          {r.days.map((d) => (
            <View key={d.key} style={{ flex: 1, height: d.ratio === null ? 4 : Math.max(4, (H * d.ratio) / 100), borderTopLeftRadius: 5, borderTopRightRadius: 5, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: d.ratio === null ? c.line : d.golden ? c.gold : c.below }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 10, paddingTop: 6 }}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => <Text key={i} style={{ flex: 1, textAlign: 'center', fontSize: 12, color: c.muted }}>{l}</Text>)}
        </View>
      </View>
      <Tiles c={c} items={[
        [`${r.goldenDays} / ${r.trackedDays}`, 'Golden days'],
        [`${r.practisedDays} / ${r.days.filter((d) => d.key <= dayKey(now) && d.key >= data.settings!.startDate).length}`, 'Days practised'],
        [`${r.answered} / ${r.asked}`, 'Check-ins answered'],
        [r.toughest ?? '–', 'Most negatives'],
      ]} />
      <BeliefList c={c} beliefs={r.beliefs} title="BELIEFS FOUND THIS WEEK" />
    </View>
  );
}

function MonthView({ c, data, now }: { c: C; data: Data; now: Date }) {
  const keys = monthKeys(now);
  const r = rangeStats(data, keys, now);
  const today = dayKey(now);
  const start = data.settings!.startDate;
  const ch = challenge(data, now);
  const lead = (keyToDate(keys[0]).getDay() + 6) % 7;
  const cells: (DayStats | null)[] = [...Array(lead).fill(null), ...r.days];
  const startedThisMonth = start > keys[0];
  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 4 }}>
        <Muted c={c}>{`${MONTHS[now.getMonth()]}${startedThisMonth ? ` · since you started on the ${keyToDate(start).getDate()}th` : ''}`}</Muted>
        <Big c={c} value={r.ratio} note={`${r.goldenDays} golden days of ${r.trackedDays}`} />
      </View>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row' }}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => <Text key={i} style={{ width: `${100 / 7}%`, textAlign: 'center', fontSize: 11, color: c.muted }}>{l}</Text>)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {cells.map((d, i) => {
            const box: ViewStyle = { height: 36, borderRadius: 6, alignItems: 'center', justifyContent: 'center' };
            let color = c.faint, bold = false;
            if (d) {
              if (d.key > today) Object.assign(box, { borderWidth: 1, borderColor: c.line }), (color = c.muted);
              else if (d.key >= start && d.ratio !== null) {
                box.backgroundColor = d.golden ? c.gold : c.line; color = d.golden ? c.onGold : c.text; bold = d.golden;
              }
              if (d.key === today) Object.assign(box, { borderWidth: 2, borderColor: c.text });
            }
            return (
              <View key={i} style={{ width: `${100 / 7}%`, padding: 2.5 }}>
                {d && <View style={box} accessible accessibilityLabel={`${shortDate(d.key)}, ${d.ratio === null ? 'no data' : `${d.ratio} percent`}`}>
                  <Text style={{ fontSize: 12, color, fontWeight: bold ? '700' : '400' }}>{keyToDate(d.key).getDate()}</Text>
                </View>}
              </View>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', gap: 16, paddingTop: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Swatch c={c} color={c.gold} /><Muted c={c} size={12}>Golden (80%+)</Muted></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Swatch c={c} color={c.line} /><Muted c={c} size={12}>Below 80%</Muted></View>
        </View>
      </View>
      <Rows c={c}>
        <Row c={c} label="30-day challenge"><Muted c={c} size={15}>{`Day ${ch.day} · ${ch.practised} practised`}</Muted></Row>
        <Row c={c} label="Beliefs rewritten"><Muted c={c} size={15}>{String(r.beliefs.length)}</Muted></Row>
        <Row c={c} label="Best day"><Muted c={c} size={15}>{r.best ? `${shortDate(r.best.key)} · ${r.best.ratio}%` : '–'}</Muted></Row>
        <Row c={c} label="Most negatives"><Muted c={c} size={15}>{r.toughest ?? '–'}</Muted></Row>
      </Rows>
    </View>
  );
}

/* ---------- settings ---------- */

function SettingsScreen({ c, data, now, update }: { c: C; data: Data; now: Date; update: (fn: (d: Data) => Data) => void }) {
  const s = data.settings!;
  const today = dayKey(now);
  const set = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    if (toMin(next.from) >= toMin(next.until)) { Alert.alert('Check the times', 'The stop time must be after the start time.'); return; }
    update((d) => ({ ...d, settings: next }));
  };
  return (
    <Page c={c}>
      <View style={{ gap: 4 }}>
        <H1 c={c}>Settings</H1>
        <Muted c={c}>Tap any time to change it.</Muted>
      </View>
      <View>
        <Label c={c}>CHECK-INS</Label>
        <Rows c={c}>
          <TimeRow c={c} label="From" value={s.from} onChange={(from) => set({ from })} />
          <TimeRow c={c} label="Until" value={s.until} onChange={(until) => set({ until })} />
          <EveryRow c={c} value={s.everyMin} onChange={(everyMin) => set({ everyMin })} />
          <Row c={c} label="Pause today">
            <Switch value={s.pausedOn === today} onValueChange={(v) => set({ pausedOn: v ? today : undefined })}
              trackColor={{ true: c.gold, false: c.line }} thumbColor={c.bg} accessibilityLabel="Pause check-ins today" />
          </Row>
        </Rows>
        <View style={{ paddingTop: 8 }}><Muted c={c} size={13}>{`${slots(s).length} check-ins a day`}</Muted></View>
      </View>
      <View>
        <Label c={c}>REMINDERS</Label>
        <Rows c={c}>
          <TimeRow c={c} label="Affirmations" value={s.affirmAt} onChange={(affirmAt) => set({ affirmAt })} />
          <TimeRow c={c} label="Limiting belief" value={s.beliefAt} onChange={(beliefAt) => set({ beliefAt })} />
        </Rows>
      </View>
      <View>
        <Label c={c}>SUMMARIES</Label>
        <Rows c={c}>
          <TimeRow c={c} label="Daily" value={s.dailyAt} onChange={(dailyAt) => set({ dailyAt })} />
          <TimeRow c={c} label="Weekly (Sunday)" value={s.weeklyAt} onChange={(weeklyAt) => set({ weeklyAt })} />
          <TimeRow c={c} label="Monthly (last day)" value={s.monthlyAt} onChange={(monthlyAt) => set({ monthlyAt })} />
        </Rows>
      </View>
      <View style={{ gap: 6 }}>
        <Label c={c}>APPEARANCE</Label>
        <Seg c={c} value={s.theme} onChange={(theme) => set({ theme })} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} />
      </View>
      <View>
        <Label c={c}>YOUR DATA</Label>
        <Rows c={c}>
          <Row c={c} label="Export my log (CSV)" onPress={() => Share.share({ message: toCsv(data), title: 'golden-ratio-log.csv' })}><Text style={{ color: c.faint, fontSize: 18 }}>›</Text></Row>
          <Row c={c} label="Restart 30-day challenge" onPress={() => Alert.alert('Restart the challenge?', 'Today becomes day 1. Your log is kept.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Restart', onPress: () => set({ startDate: today }) },
          ])}><Text style={{ color: c.faint, fontSize: 18 }}>›</Text></Row>
        </Rows>
        <View style={{ paddingTop: 8 }}><Muted c={c} size={13}>Everything stays on this phone.</Muted></View>
      </View>
    </Page>
  );
}
