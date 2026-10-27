import * as N from 'expo-notifications';
import { Platform } from 'react-native';
import { addDays, dayKey, fmtHour, keyToDate, Settings, slots, toMin } from './logic';

N.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

const CHANNEL = 'reminders';
// shortcut: check-ins are scheduled 7 days ahead as one-off alarms and topped up every time the app opens;
// iOS allows only 64 pending, so cap per-day count there before an iPhone build.
const DAYS_AHEAD = 7;

// ask=false only checks; the permission prompt is shown once, from the setup screen.
export async function setupNotifications(ask = true): Promise<boolean> {
  if (Platform.OS === 'android') {
    await N.setNotificationChannelAsync(CHANNEL, { name: 'Check-ins and reminders', importance: N.AndroidImportance.HIGH });
  }
  // Both buttons open the app so the answer is always recorded, even if the app was closed.
  await N.setNotificationCategoryAsync('checkin', [
    { identifier: 'pos', buttonTitle: 'Positive', options: { opensAppToForeground: true } },
    { identifier: 'neg', buttonTitle: 'Negative', options: { opensAppToForeground: true } },
  ]);
  const cur = await N.getPermissionsAsync();
  if (cur.granted) return true;
  if (!ask) return false;
  return (await N.requestPermissionsAsync()).granted;
}

const at = (key: string, time: string) => {
  const d = keyToDate(key); const m = toMin(time);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d;
};

export async function reschedule(s: Settings, now = new Date()) {
  await N.cancelAllScheduledNotificationsAsync();
  const today = dayKey(now);
  const jobs: Promise<string>[] = [];
  const once = (date: Date, content: N.NotificationContentInput) =>
    jobs.push(N.scheduleNotificationAsync({ content, trigger: { type: N.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL } }));
  const daily = (time: string, content: N.NotificationContentInput) => {
    const m = toMin(time);
    jobs.push(N.scheduleNotificationAsync({ content, trigger: { type: N.SchedulableTriggerInputTypes.DAILY, hour: Math.floor(m / 60), minute: m % 60, channelId: CHANNEL } }));
  };

  for (let i = 0; i < DAYS_AHEAD; i++) {
    const key = addDays(today, i);
    if (s.pausedOn === key) continue;
    for (const t of slots(s)) {
      const date = at(key, t);
      if (date <= now) continue;
      once(date, { title: `${fmtHour(t)} check-in`, body: 'How are you feeling right now?', categoryIdentifier: 'checkin', data: { type: 'checkin', day: key, time: t } });
    }
  }

  daily(s.affirmAt, { title: 'Affirmation time', body: 'Feel first: put on music or something that makes you smile. Then say your affirmations.', data: { type: 'affirm' } });
  daily(s.beliefAt, { title: "Find today's limiting belief", body: 'Today I felt ___ because ___.', data: { type: 'belief' } });
  daily(s.dailyAt, { title: 'Your day summary', body: "See today's golden ratio.", data: { type: 'insights', tab: 'day' } });

  const wm = toMin(s.weeklyAt);
  jobs.push(N.scheduleNotificationAsync({
    content: { title: 'Your week summary', body: 'How golden was your week?', data: { type: 'insights', tab: 'week' } },
    trigger: { type: N.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: Math.floor(wm / 60), minute: wm % 60, channelId: CHANNEL }, // 1 = Sunday
  }));

  // Last day of this month, or next month if that time has passed.
  let monthEnd = at(dayKey(new Date(now.getFullYear(), now.getMonth() + 1, 0, 12)), s.monthlyAt);
  if (monthEnd <= now) monthEnd = at(dayKey(new Date(now.getFullYear(), now.getMonth() + 2, 0, 12)), s.monthlyAt);
  once(monthEnd, { title: 'Your month summary', body: 'See your month of golden days.', data: { type: 'insights', tab: 'month' } });

  await Promise.all(jobs);
}
