/**
 * The monthly owner report (system context): from the 2nd of each month (IST), last month's
 * report goes to every Owner by email as a PDF, once. A failed send is retried on the next run.
 */
import { loadActor } from "@/lib/access/actor";
import { guardAs } from "@/lib/access/guard";
import { systemPrisma } from "@/lib/db/client";
import { todayLocal } from "@/lib/format/dates";
import { tablesToPdf } from "@/server/books/export";
import { channelsFromEnv } from "@/server/notify/channels";
import { ownerMonthlyReport, previousMonth } from "@/server/insights/monthly";

export async function runOwnerReport(now = new Date(), opts: { force?: string } = {}) {
  const db = systemPrisma();
  const today = todayLocal("Asia/Kolkata", now);
  if (!opts.force && Number(today.slice(8, 10)) < 2) return { sent: 0, skipped: "before the 2nd" };
  const month = opts.force ?? previousMonth(today);
  const orgs = await db.organization.findMany({ where: { status: { in: ["TRIAL", "ACTIVE"] } }, select: { id: true } });
  let sent = 0;
  const email = channelsFromEnv().email;
  for (const org of orgs) {
    const done = await db.reportDispatch.findUnique({ where: { organizationId_kind_period: { organizationId: org.id, kind: "owner_monthly", period: month } }, select: { sentAt: true } });
    if (done?.sentAt) continue;
    const owners = await db.membership.findMany({ where: { organizationId: org.id, status: "ACTIVE", role: { baseRole: "OWNER_ADMIN" } }, select: { userId: true, user: { select: { email: true } } }, orderBy: { createdAt: "asc" } });
    const recipients = owners.map((o) => o.user.email).filter(Boolean);
    let error: string | null = null;
    try {
      if (!owners.length) throw new Error("no active owner");
      if (!email) throw new Error("email isn't set up (RESEND_API_KEY)");
      const actor = await loadActor(db, owners[0].userId);
      const r = await guardAs(actor, ownerMonthlyReport.opts, (ctx) => ownerMonthlyReport.within(ctx, month));
      const pdf = await tablesToPdf(r.tables, { title: r.title, subtitle: r.subtitle });
      const from = process.env.EMAIL_FROM || "FarmFete <onboarding@resend.dev>";
      for (const to of recipients) {
        await email.send({ // throws when the provider refuses
          from, to, subject: r.title, attachments: [{ filename: `farmfete-owner-report-${month}.pdf`, content: pdf }], tags: { kind: "owner_monthly" },
          text: `${r.title}\n\n${r.subtitle}\n\nThe full report is attached as a PDF. The live figures are on your dashboard: ${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/admin`,
          html: `<p><strong>${r.title}</strong></p><p>${r.subtitle}</p><p>The full report is attached as a PDF. Live figures are on <a href="${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/admin">your dashboard</a>.</p>`,
        });
      }
      sent++;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : "failed";
    }
    await db.reportDispatch.upsert({
      where: { organizationId_kind_period: { organizationId: org.id, kind: "owner_monthly", period: month } },
      create: { organizationId: org.id, kind: "owner_monthly", period: month, recipients, sentAt: error ? null : new Date(), error },
      update: { recipients, sentAt: error ? null : new Date(), error },
    });
  }
  return { sent, month };
}

export const OWNER_REPORT_JOBS = {
  "owner-report": { everyMinutes: 60, run: () => runOwnerReport() },
} as const;
