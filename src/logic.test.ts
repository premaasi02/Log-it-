// Run: npx tsx src/logic.test.ts
import assert from 'node:assert/strict';
import { challenge, dayStats, defaultSettings, emptyData, fmtTime, monthKeys, pendingSlot, rangeStats, slots, weekKeys } from './logic';

const d = emptyData();
d.settings = defaultSettings('2026-10-16');
assert.equal(slots(d.settings).length, 16);
assert.equal(slots({ from: '07:00', until: '22:00', everyMin: 120 }).length, 8);
assert.equal(fmtTime('21:30'), '9:30 PM');
assert.equal(fmtTime('00:05'), '12:05 AM');

// Today at 6:30 PM: 9 positive, 2 negative, 12:00 missed, rest later.
const now = new Date(2026, 9, 27, 18, 30);
const pos = ['07:00', '08:00', '10:00', '11:00', '13:00', '15:00', '16:00', '17:00', '18:00'];
d.checkins['2026-10-27'] = Object.fromEntries([...pos.map((t) => [t, 'pos']), ['09:00', 'neg'], ['14:00', 'neg']]);
const t = dayStats(d, '2026-10-27', now);
assert.deepEqual([t.pos, t.neg, t.missed, t.ratio, t.golden], [9, 2, 1, 82, true]);
assert.equal(t.cells.filter((c) => c.mood === 'later').length, 4);

// Practised needs both affirmations and belief.
d.affirmDone['2026-10-27'] = '2026-10-27T08:04:00';
assert.equal(dayStats(d, '2026-10-27', now).practised, false);
d.beliefs['2026-10-27'] = { felt: 'ignored', because: 'nobody notices my work', rewrite: 'My work matters.', at: '' };
assert.equal(dayStats(d, '2026-10-27', now).practised, true);

// Days before the challenge started never count as missed.
assert.equal(dayStats(d, '2026-10-10', now).missed, 0);

// Week is Monday..Sunday; ratio pools answers; future days ignored.
assert.deepEqual(weekKeys(now), ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
d.checkins['2026-10-26'] = { '15:00': 'neg', '16:00': 'neg', '07:00': 'pos' };
const w = rangeStats(d, weekKeys(now), now);
assert.equal(w.ratio, Math.round((10 * 100) / 14));
assert.equal(w.toughest, '2 PM–4 PM'); // 14:00, 15:00 negatives (and 16:00 ties later windows)
assert.equal(w.practisedDays, 1);
assert.equal(monthKeys(now).length, 31);

const c = challenge(d, now);
assert.deepEqual([c.day, c.practised, c.done], [12, 1, false]);

// 6:30 PM → 18:00 slot already answered; 6:10 PM with no answer → pending.
assert.equal(pendingSlot(d, now), null);
delete d.checkins['2026-10-27']['18:00'];
assert.equal(pendingSlot(d, now), '18:00');
d.settings.pausedOn = '2026-10-27';
assert.equal(pendingSlot(d, now), null);

console.log('logic ok');
