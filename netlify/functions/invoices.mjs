import { readToken } from "./_lib/auth.mjs";
import { listForParent, listAll, createInvoice, markPaid, editInvoice, cancelInvoice, refundInvoice } from "./_lib/invoices.mjs";
import { generateInvoices } from "./_lib/billing.mjs";
import { invoiceIssued } from "./_lib/events.mjs";
import { logAction } from "./_lib/audit.mjs";
import { listChildren, listAllChildren } from "./_lib/children.mjs";
import { listEnrolments, markCustomBilled, setEnrolmentFlags } from "./_lib/enrolments.mjs";
import { listTeachers } from "./_lib/teachers.mjs";
import { freeLessonEligible, minusOneLesson } from "./_lib/freelesson.mjs";
import { adminCan } from "./_lib/auth.mjs";
import { listCourses } from "./_lib/courses.mjs";
import { listClasses } from "./_lib/classes.mjs";
import { periodTotal } from "./_lib/pricing.mjs";
import { getPricing } from "./_lib/pricing-settings.mjs";
import { json, err } from "./_lib/http.mjs";

export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");

  if (req.method === "GET") {
    if (payload.role === "admin") return (await adminCan(payload, "invoices")) ? json({ invoices: await listAll() }) : err(403, "Your account doesn't have access to this area.");
    if (payload.role !== "parent") return err(403, "Not available for this account type.");
    return json({ invoices: await listForParent(payload.id) });
  }

  if (req.method === "POST") {
    if (payload.role !== "admin" || !(await adminCan(payload, "invoices"))) return err(403, "Only admin can create invoices.");
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }

    if (body.generateForPeriod) {
      const r = await generateInvoices({ period: body.period, dueDate: body.dueDate, siblingDiscountPct: body.siblingDiscountPct, origin: new URL(req.url).origin });
      await logAction(payload, "Generated invoices", `${body.period || ""}: ${r.created} created, ${r.skipped} already billed`);
      return json(r);
    }

    const { invoice, error } = await createInvoice(body);
    if (error) return err(400, error);
    await invoiceIssued(invoice, new URL(req.url).origin);
    await logAction(payload, "Created an invoice", `${invoice.id} £${invoice.total}`);
    return json({ invoice });
  }

  if (req.method === "PATCH") {
    if (payload.role !== "admin" || !(await adminCan(payload, "invoices"))) return err(403, "Only admin can update invoices.");
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    if (!body.parentId || !body.id) return err(400, "Missing invoice.");
    const action = body.action || "paid";
    const r = action === "edit" ? await editInvoice(body.parentId, body.id, body)
      : action === "cancel" ? await cancelInvoice(body.parentId, body.id, body.note)
      : action === "refund" ? await refundInvoice(body.parentId, body.id, body)
      : await markPaid(body.parentId, body.id, { manual: true });
    if (r.error) return err(400, r.error);
    await logAction(payload, { edit: "Edited an invoice", cancel: "Cancelled an invoice", refund: "Recorded a refund", paid: "Marked an invoice paid" }[action] || "Updated an invoice", `${body.id}${action === "refund" ? " £" + body.amount : ""}`);
    return json({ invoice: r.invoice });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/invoices" };
