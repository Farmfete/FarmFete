/**
 * Every Monday (IST, from 7 am) each Owner gets the weekly Excel workbook by email: an off-site
 * copy of bookings, clients, queries, payments, expenses and the books that doesn't depend on
 * the app or the database backups. Once per week; a failed send is retried on the next run.
 */
import { loadActor } from "@/lib/access/actor";
import { guardAs } from "@/lib/access/guard";
import { systemPrisma } from "@/lib/db/client";
import { addDays, todayLocal } from "@/lib/format/dates";
import { weeklyExport } from "@/server/backup/weekly";
import { tablesToXlsx } from "@/server/books/export";
import { channelsFromEnv } from "@/server/notify/channels";

/** Monday of the IST week containing `now`. */
export function weekOf(now: Date) {
  const today = todayLocal("Asia/Kolkata", now);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(today, -((dow + 6) % 7));
}

export async function runWeeklyExport(now = new Date(), opts: { force?: boolean } = {}) {
  const db = systemPrisma();
  const today = todayLocal("Asia/Kolkata", now);
  const hourIst = (now.getUTCHours() + 5 + (now.getUTCMinutes() >= 30 ? 1 : 0)) % 24;
  const week = weekOf(now);
  if (!opts.force && (today !== week || hourIst < 7)) return { sent: 0, skipped: "not Monday morning" };
  const orgs = await db.organization.findMany({ where: { status: { in: ["TRIAL", "ACTIVE"] } }, select: { id: true } });
  const email = channelsFromEnv().email;
  let sent = 0;
  for (const org of orgs) {
    const done = await db.reportDispatch.findUnique({ where: { organizationId_kind_period: { organizationId: org.id, kind: "weekly_export", period: week } }, select: { sentAt: true } });
    if (done?.sentAt) continue;
    const owners = await db.membership.findMany({ where: { organizationId: org.id, status: "ACTIVE", role: { baseRole: "OWNER_ADMIN" } }, select: { userId: true, user: { select: { email: true } } }, orderBy: { createdAt: "asc" } });
    const recipients = owners.map((o) => o.user.email).filter(Boolean);
    let error: string | null = null;
    try {
      if (!owners.length) throw new Error("no active owner");
      if (!email) throw new Error("email isn't set up (RESEND_API_KEY)");
      const actor = await loadActor(db, owners[0].userId);
      const asOf = addDays(week, -1); // up to Sunday
      const tables = await guardAs(actor, weeklyExport.opts, (ctx) => weeklyExport.within(ctx, asOf));
      const xlsx = await tablesToXlsx(tables);
      const from = process.env.EMAIL_FROM || "FarmFete <onboarding@resend.dev>";
      const counts = tables.slice(2).map((t) => `${t.title}: ${t.rows.length}`).join(", ");
      for (const to of recipients) {
        await email.send({
          from, to, subject: `FarmFete weekly export — week of ${week}`, tags: { kind: "weekly_export" },
          attachments: [{ filename: `farmfete-export-${week}.xlsx`, content: xlsx }],
          text: `Your weekly copy of FarmFete's data (to ${asOf}) is attached as an Excel workbook.\n\n${counts}.\n\nKeep it somewhere safe: it contains guests' contact details.`,
          html: `<p>Your weekly copy of FarmFete's data (to ${asOf}) is attached as an Excel workbook.</p><p>${counts}.</p><p>Keep it somewhere safe: it contains guests' contact details.</p>`,
        });
      }
      sent++;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : "failed";
    }
    await db.reportDispatch.upsert({
      where: { organizationId_kind_period: { organizationId: org.id, kind: "weekly_export", period: week } },
      create: { organizationId: org.id, kind: "weekly_export", period: week, recipients, sentAt: error ? null : new Date(), error },
      update: { recipients, sentAt: error ? null : new Date(), error },
    });
  }
  return { sent, week };
}

export const WEEKLY_EXPORT_JOBS = {
  "weekly-export": { everyMinutes: 60, run: () => runWeeklyExport() },
} as const;
