// Sends real email via Resend (https://resend.com) — a simple HTTP API, no
// SMTP setup needed. Entirely optional: every function here checks whether
// RESEND_API_KEY is set and quietly does nothing if it isn't, so the site
// works with zero email setup and gains real email the moment a key is added.

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY);
const FROM = () => process.env.EMAIL_FROM || "Ma3an Education Academies <onboarding@resend.dev>";

async function send({ to, subject, html }) {
  if (!emailConfigured()) return { skipped: true };
  // Teacher emails are held back unless admin has switched them on (off by default).
  try {
    const list = (Array.isArray(to) ? to : [to]).filter(Boolean);
    const { teacherEmailsOn } = await import("./email-settings.mjs");
    if (!(await teacherEmailsOn())) {
      const { isTeacherEmail } = await import("./teachers.mjs");
      for (const a of list) if (await isTeacherEmail(a)) { console.log("Teacher email held back (switched off):", subject); return { skipped: true, teacher: true }; }
    }
  } catch (e) { console.error("teacher email check failed — not sending", e); return { skipped: true }; }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      body: JSON.stringify({ from: FROM(), to, subject, html }),
    });
    if (!res.ok) { console.error("Resend error", res.status, await res.text().catch(() => "")); return { error: true }; }
    return { ok: true };
  } catch (e) { console.error("Resend request failed", e); return { error: true }; }
}

const wrap = (title, bodyHtml) => `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px">
  <h2 style="color:#123B63;margin-bottom:4px">${title}</h2>
  ${bodyHtml}
  <p style="color:#8a94a3;font-size:12px;margin-top:32px">Ma3an Education Academies (MEA)</p>
</div>`;

export async function sendVerificationEmail(to, name, link) {
  return send({
    to, subject: "Confirm your MEA account",
    html: wrap("Confirm your email", `
      <p>Hi ${name},</p>
      <p>Thanks for creating a parent account with MEA. Click below to confirm your email address and finish setting up your account.</p>
      <p style="margin:24px 0"><a href="${link}" style="background:#D1174D;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Confirm my email</a></p>
      <p style="color:#5A6E85;font-size:13px">This link works for 60 minutes. If you didn't create this account, you can ignore this email.</p>`),
  });
}

export async function sendPasswordResetEmail(to, name, link) {
  return send({
    to, subject: "Reset your MEA password",
    html: wrap("Reset your password", `
      <p>Hi ${name},</p>
      <p>We received a request to reset your MEA password. Click below to choose a new one.</p>
      <p style="margin:24px 0"><a href="${link}" style="background:#0672AB;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Reset my password</a></p>
      <p style="color:#5A6E85;font-size:13px">This link works for 60 minutes. If you didn't request this, you can ignore this email — your password won't change.</p>`),
  });
}

const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** "You have a new message" — includes the message itself, and the button opens that
    conversation directly (after signing in, if they aren't already). */
export async function sendNewMessageEmail(to, name, fromName, link, { subject, text } = {}) {
  const body = String(text || "").slice(0, 3000);
  return send({
    to, subject: `New message from ${fromName}${subject ? ": " + subject : ""}`.slice(0, 150),
    html: wrap("New message", `
      <p>Hi ${escHtml(name)},</p>
      <p>You have a new message from <strong>${escHtml(fromName)}</strong>${subject ? ` about <strong>${escHtml(subject)}</strong>` : ""}:</p>
      ${body ? `<div style="border-left:4px solid #0672AB;background:#F3F7FB;padding:12px 16px;margin:16px 0;white-space:pre-wrap;color:#1B2B3A">${escHtml(body)}</div>` : ""}
      <p style="margin:24px 0"><a href="${link}" style="background:#0672AB;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Open in Messages</a></p>
      <p style="color:#5A6E85;font-size:13px">Please reply in My MEA rather than to this email. You can turn these emails off in Settings &gt; Notifications.</p>`),
  });
}

/** A general-purpose notice: a heading, a few short paragraphs (plain text, escaped) and
    an optional button. Used for enrolment decisions, invoices, reminders, cancellations
    and admin alerts, so they all look the same. */
export async function sendNotice({ to, name, subject, heading, paragraphs = [], button }) {
  if (!to) return { skipped: true };
  return send({
    to, subject: String(subject).slice(0, 150),
    html: wrap(escHtml(heading || subject), `
      ${name ? `<p>Hi ${escHtml(name)},</p>` : ""}
      ${paragraphs.filter(Boolean).map((p) => `<p style="white-space:pre-wrap">${escHtml(p)}</p>`).join("")}
      ${button && button.link ? `<p style="margin:24px 0"><a href="${escHtml(button.link)}" style="background:#0672AB;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">${escHtml(button.label)}</a></p>` : ""}`),
  });
}

/** Invite for an account MEA created for a family: one button to choose a password,
    which also confirms the email address. */
export async function sendAccountInviteEmail(to, name, link, children = []) {
  const kids = children.length ? `<p>We've already added ${escHtml(children.join(", "))} to your account.</p>` : "";
  return send({
    to, subject: "Your MEA parent account is ready",
    html: wrap("Welcome to MEA", `
      <p>Hi ${escHtml(name)},</p>
      <p>We've set up your MEA parent account for <strong>${escHtml(to)}</strong>. Press the button below, choose a password, and you're in. That's all you need to do.</p>
      ${kids}
      <p style="margin:24px 0"><a href="${link}" style="background:#D1174D;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Set up my account</a></p>
      <p style="color:#5A6E85;font-size:13px">This link works for 14 days. After that, use "Forgot password?" on the sign-in page with this email address. If you weren't expecting this, you can ignore it.</p>`),
  });
}
