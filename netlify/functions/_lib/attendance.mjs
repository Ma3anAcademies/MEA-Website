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
