/* "First lesson free" — a child's first lesson with each teacher costs nothing and needs
   no payment up front. A child qualifies when they've never had a place (active, awaiting
   payment or completed) in any of that teacher's classes, and no free lesson with that
   teacher was given before. If a class has no real teacher assigned yet, the class itself
   counts as "the teacher", so the family still gets their free first lesson.

   When admin accepts a qualifying request, the child goes straight onto the class (no
   payment first). Any further lessons in the period they chose are invoiced separately,
   due after the free lesson. For a student admin adds directly, the free lesson comes off
   their next monthly invoice instead. */
export const FREE_LESSON_FROM = Date.parse("2026-11-29T00:00:00Z"); // students already enrolled before this aren't new
const HAD_LESSONS = new Set(["Active", "Completed", "Awaiting Payment"]);

/** Who a class's lessons are "with": its teacher if that's a real account, otherwise the class itself. */
export const teacherKey = (cls, realTeacherIds) => (cls && cls.teacherId && (!realTeacherIds || realTeacherIds.has(cls.teacherId)) ? "t:" + cls.teacherId : "c:" + (cls && cls.id));

export function freeLessonEligible(enrolment, cls, allEnrolments, allClasses, { firstPayment = false, realTeacherIds } = {}) {
  if (!enrolment || !cls) return false;
  if (enrolment.freeLessonApplied || enrolment.firstBilled) return false;
  if (!firstPayment && !(Number(enrolment.created) >= FREE_LESSON_FROM)) return false;
  const key = teacherKey(cls, realTeacherIds);
  const sameTeacher = new Set(allClasses.filter((c) => teacherKey(c, realTeacherIds) === key).map((c) => c.id));
  return !allEnrolments.some((e) => e.id !== enrolment.id && e.childId === enrolment.childId && sameTeacher.has(e.classId)
    && (HAD_LESSONS.has(e.status) || e.freeLessonApplied || e.firstBilled));
}

/** Takes one lesson's fee off a line total (never below zero). */
export const minusOneLesson = (total, feePerLesson, lessons) => (lessons >= 1 ? Math.max(0, Math.round((total - feePerLesson) * 100) / 100) : total);

/** Date (ISO) of a class's next lesson on or after `fromISO`, or null. */
export function nextLessonDate(cls, fromISO) {
  const dows = new Set((cls.days || []).map((d) => d.d));
  let d = fromISO > (cls.startDate || "") ? fromISO : cls.startDate || fromISO;
  for (let i = 0; i < 14; i++) {
    if (cls.endDate && d > cls.endDate) return null;
    if (dows.has(new Date(d + "T12:00:00Z").getUTCDay())) return d;
    const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10);
  }
  return null;
}
