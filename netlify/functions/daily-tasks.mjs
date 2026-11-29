import { runDaily } from "./_lib/daily.mjs";

// Netlify runs this every morning (scheduled function — no web address). See
// _lib/daily.mjs for what it does: reminders, invoice chasers, leaving dates, and
// (if switched on) the automatic monthly invoices.
export default async () => {
  const r = await runDaily();
  console.log("daily tasks", JSON.stringify(r));
  return new Response("ok");
};

export const config = { schedule: "0 7 * * *" };
