// 曜日と時間帯で「ブロックする時間」を絞り込むための共通処理。
// background.js（importScripts）と options.js・popup.js（<script>）の両方から読み込む。
//
// 保存形式: settings.schedule = {
//   enabled: true,
//   slots: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }, ...]
// }
//   days は Date#getDay() と同じ番号（0=日曜 〜 6=土曜）
//   end が start より前なら日付をまたぐ（金 22:00〜02:00 は土曜 02:00 まで）
//   start と end が同じなら、その曜日の start から24時間（00:00〜00:00 で終日）
// enabled が false のとき、または有効な時間帯が1つもないときは、いつでもブロックする。

const DAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];
// 画面に並べる順（月曜はじまり）。
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_MS = 24 * 60 * 60 * 1000;

function parseTime(text) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text || "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function formatMinutes(totalMinutes) {
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function normalizeSlot(raw) {
  if (!raw || typeof raw !== "object") return null;
  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
        .sort((a, b) => a - b)
    : [];
  const start = parseTime(raw.start);
  const end = parseTime(raw.end);
  if (!days.length || start === null || end === null) return null;
  return { days, start: formatMinutes(start), end: formatMinutes(end) };
}

function normalizeSchedule(raw) {
  const slots = raw && Array.isArray(raw.slots) ? raw.slots.map(normalizeSlot).filter(Boolean) : [];
  return { enabled: Boolean(raw && raw.enabled), slots };
}

function isScheduleLimited(schedule) {
  return Boolean(schedule && schedule.enabled && schedule.slots && schedule.slots.length);
}

// now の前日から daysAhead 日先までの、ブロックする区間 [start, end) を重なりをまとめて返す。
function getScheduleIntervals(schedule, now, daysAhead = 8) {
  const intervals = [];
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);

  for (let offset = -1; offset <= daysAhead; offset += 1) {
    const day = new Date(base);
    day.setDate(base.getDate() + offset);
    const weekday = day.getDay();

    for (const slot of schedule.slots) {
      if (!slot.days.includes(weekday)) continue;
      const startMinutes = parseTime(slot.start);
      const endMinutes = parseTime(slot.end);

      const start = new Date(day);
      start.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
      const end = new Date(day);
      if (endMinutes <= startMinutes) end.setDate(end.getDate() + 1);
      end.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
      intervals.push({ start: start.getTime(), end: end.getTime() });
    }
  }

  intervals.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

// いまが時間帯の中か（active）と、次に切り替わる時刻（nextChange）を返す。
// 時間帯で絞っていないときは常に active で、nextChange は null。
function getScheduleState(schedule, now = Date.now()) {
  if (!isScheduleLimited(schedule)) return { active: true, nextChange: null };

  for (const interval of getScheduleIntervals(schedule, now)) {
    if (interval.end <= now) continue;
    if (interval.start <= now) return { active: true, nextChange: interval.end };
    return { active: false, nextChange: interval.start };
  }
  return { active: false, nextChange: null };
}

// 「18:00」「明日 9:00」「月曜 9:00」のように、次の切り替え時刻を短く表す。
function formatScheduleTime(timestamp, now = Date.now()) {
  const date = new Date(timestamp);
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const dayDiff = Math.round((new Date(date).setHours(0, 0, 0, 0) - today.getTime()) / DAY_MS);
  if (dayDiff === 0) return time;
  if (dayDiff === 1) return `明日 ${time}`;
  if (dayDiff >= 7) return `来週${DAY_LABELS[date.getDay()]}曜 ${time}`;
  return `${DAY_LABELS[date.getDay()]}曜 ${time}`;
}
