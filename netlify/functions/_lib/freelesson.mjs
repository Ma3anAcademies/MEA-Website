/* "First lesson free" — every student's first lesson with each individual teacher is
   free. A student qualifies for a free lesson with a teacher when they have never had
   a place (active, awaiting payment or completed) in any of that teacher's classes,
   and no free lesson with that teacher has been given before. The free lesson comes
   off the first invoice that covers the class: the "first payment" invoice when a
   request is accepted, or the next monthly invoice for a student added directly. */
export const FREE_LESSON_FROM = Date.parse("2026-11-29T00:00:00Z"); // students already enrolled before this aren't new
const HAD_LESSONS = new Set(["Active", "Completed", "Awaiting Payment"]);

export function freeLessonEligible(enrolment, cls, allEnrolments, allClasses, { firstPayment = false } = {}) {
  if (!enrolment || !cls || !cls.teacherId) return false;
  if (enrolment.freeLessonApplied || enrolment.firstBilled) return false;
  if (!firstPayment && !(Number(enrolment.created) >= FREE_LESSON_FROM)) return false;
  const teacherClassIds = new Set(allClasses.filter((c) => c.teacherId === cls.teacherId).map((c) => c.id));
  return !allEnrolments.some((e) => e.id !== enrolment.id && e.childId === enrolment.childId && teacherClassIds.has(e.classId)
    && (HAD_LESSONS.has(e.status) || e.freeLessonApplied || e.firstBilled));
}

/** Takes one lesson's fee off a line total (never below zero). */
export const minusOneLesson = (total, feePerLesson, lessons) => (lessons >= 1 ? Math.max(0, Math.round((total - feePerLesson) * 100) / 100) : total);
