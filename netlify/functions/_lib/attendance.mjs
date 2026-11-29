import { getNamedStore, listJSON } from "./store.mjs";

const store = () => getNamedStore("attendance");
const key = (classId, date, childId) => `a:${classId}:${date}:${childId}`;

export async function listAttendanceForSession(classId, date) {
  const out = await listJSON(store(), `a:${classId}:${date}:`);
  return out;
}
export async function listAttendanceForChild(childId) {
  const out = await listJSON(store(), "a:", (k) => k.endsWith(`:${childId}`));
  return out;
}
export async function setAttendance(classId, date, childId, status) {
  if (!["Present", "Late", "Absent", "Excused"].includes(status)) return { error: "Invalid status." };
  const rec = { classId, date, childId, status, recordedAt: Date.now() };
  await store().setJSON(key(classId, date, childId), rec);
  return { attendance: rec };
}
/** Every lesson (class + date) that has attendance recorded — read from the record names
    alone, so it's quick. Used to work out pay from attendance (Admin → Teachers → Wages). */
export async function listAttendanceTaken(fromISO, toISO) {
  const { blobs } = await store().list({ prefix: "a:" });
  const seen = new Set();
  for (const b of blobs) { const [, classId, date] = b.key.split(":"); if ((!fromISO || date >= fromISO) && (!toISO || date <= toISO)) seen.add(classId + "|" + date); }
  return [...seen].map((x) => { const [classId, date] = x.split("|"); return { classId, date }; });
}
