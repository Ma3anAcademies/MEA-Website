import { readToken, adminCan } from "./_lib/auth.mjs";
import { listThreadsFor, getThread, createThread, listMessages, addMessage, markRead, listAllThreads } from "./_lib/messages.mjs";
import { notifyNewMessage } from "./_lib/notify.mjs";
import { listClasses } from "./_lib/classes.mjs";
import { listEnrolments } from "./_lib/enrolments.mjs";
import { listAllChildren } from "./_lib/children.mjs";
import { getTeacher } from "./_lib/teachers.mjs";
import { getParent } from "./_lib/parents.mjs";
import { json, err } from "./_lib/http.mjs";

/* A conversation has two sides: the "parent" side (a parent — or a teacher, when a
   teacher writes to the MEA team) and the "staff" side (a teacher, or "admin" for the
   shared MEA support inbox). Either side can start one:
   - parents write to MEA or to their child's teacher;
   - teachers write to a family in one of their classes, or to the MEA team;
   - admin writes to any parent or teacher.
   Admin (with the support permission) can also read every conversation, read-only. */
const sideOf = (th, payload) => (th.parentId === payload.id ? "parent" : th.staffId === payload.id ? "staff" : null);

async function teacherTeaches(teacherId, parentId) {
  const mine = new Set((await listClasses()).filter((c) => c.teacherId === teacherId).map((c) => c.id));
  const [enrolments, children] = await Promise.all([listEnrolments(), listAllChildren()]);
  return enrolments.some((e) => mine.has(e.classId) && ["Active", "Awaiting Payment"].includes(e.status) && (children.find((c) => c.id === e.childId) || {}).parentId === parentId);
}

export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");
  const url = new URL(req.url);
  const isAdmin = payload.role === "admin";
  if (isAdmin && !(await adminCan(payload, "support"))) return err(403, "Your account doesn't have access to this area.");

  if (req.method === "GET") {
    if (url.searchParams.get("all") && isAdmin) return json({ threads: (await listAllThreads()).sort((a, b) => (b.lastAt || b.createdAt) - (a.lastAt || a.createdAt)) });
    const threadId = url.searchParams.get("thread");
    if (threadId) {
      const th = await getThread(threadId);
      const side = th && sideOf(th, payload), audit = !side && isAdmin && url.searchParams.get("audit");
      if (!th || (!side && !audit)) return err(403, "Not your conversation.");
      const messages = await listMessages(threadId);
      if (side) await markRead(threadId, side === "parent");
      return json({ thread: th, messages, readOnly: !!audit });
    }
    const rows = payload.role === "parent" ? await listThreadsFor(payload.id, "parent")
      : payload.role === "teacher" ? [...(await listThreadsFor(payload.id, "staff")), ...(await listThreadsFor(payload.id, "parent"))]
      : await listThreadsFor(payload.id, "staff");
    const threads = await Promise.all(rows.map((row) => getThread(row.id)));
    return json({ threads: threads.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt) });
  }

  if (req.method === "POST") {
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    const origin = url.origin;
    if (body.threadId) {
      const th = await getThread(body.threadId);
      const side = th && sideOf(th, payload);
      if (!side) return err(403, "Not your conversation.");
      const { message, error } = await addMessage(body.threadId, payload.id, body.message, side === "parent");
      if (error) return err(400, error);
      await notifyNewMessage(th, { id: payload.id, role: payload.role, side }, origin, message.body);
      return json({ message });
    }
    // Starting a new conversation.
    let parentId, staffId, side;
    if (payload.role === "parent") {
      if (!body.staffId) return err(400, "Missing recipient.");
      parentId = payload.id; staffId = body.staffId; side = "parent";
    } else if (payload.role === "teacher") {
      if (body.toAdmin) { parentId = payload.id; staffId = "admin"; side = "parent"; }
      else {
        if (!body.parentId || !(await teacherTeaches(payload.id, body.parentId))) return err(403, "You can only message families in your classes.");
        parentId = body.parentId; staffId = payload.id; side = "staff";
      }
    } else if (isAdmin) {
      if (body.parentId) { if (!(await getParent(body.parentId))) return err(404, "That parent wasn't found."); parentId = body.parentId; }
      else if (body.teacherId) { if (!(await getTeacher(body.teacherId))) return err(404, "That teacher wasn't found."); parentId = body.teacherId; }
      else return err(400, "Choose who to message.");
      staffId = "admin"; side = "staff";
    } else return err(403, "Not allowed.");
    const { thread, error } = await createThread(parentId, staffId, body.subject, body.childId, body.classId);
    if (error) return err(400, error);
    const { error: msgErr } = await addMessage(thread.id, payload.id, body.message, side === "parent");
    if (msgErr) return err(400, msgErr);
    await notifyNewMessage(thread, { id: payload.id, role: payload.role, side }, origin, body.message);
    return json({ thread: await getThread(thread.id) });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/messages" };
