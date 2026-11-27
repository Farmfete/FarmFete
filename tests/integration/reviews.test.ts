/**
 * Reviews against the real database: the signed one-tap link sent the day after check-out,
 * the form (stars, categories, NPS, photos, consent), the thank-you page links, low scores
 * alerting the Owner and Manager with a follow-up task, staff on duty linked, external reviews
 * typed in or imported from CSV, replies, publishing, issue tags and the analytics.
 */
import { describe, expect, it, vi, beforeAll } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { memoryStorage } from "@/server/storage";
import { createOfflineBooking } from "@/server/bookings/backoffice";
import { ensureReviewInvite, staffOnDuty } from "@/server/reviews/core";
import { reviewLink, submitReviewByLink } from "@/server/reviews/public";
import {
  addExternalReview, addReviewNote, importReviewsCsv, parseCsv, replyToReview, reviewPhoto, resolveReview, reviewAnalytics, reviewDetail, reviewList, saveReviewSettings, setReviewPublished, setReviewTags,
} from "@/server/reviews/admin";
import { runDispatcher, runGuestJourney } from "@/jobs/notifications";
import { addDays, todayLocal } from "@/lib/format/dates";
import { db, seed, staffActor } from "../support/actors";

const storage = memoryStorage();
const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 9, 8, 7, Math.floor(Math.random() * 250)])], "p.jpg", { type: "image/jpeg" });
const unitId = async (name: string) => (await db().unit.findFirstOrThrow({ where: { propertyId: seed().propertyId, name }, select: { id: true } })).id;
let k = 0;

/** A finished stay: booked on account, moved into the past, checked in by the caretaker, checked out. */
async function pastStay(opts: { checkOut: string; channel?: "AIRBNB"; caretakerCheckedIn?: boolean }) {
  const manager = await staffActor("manager");
  const r = await createOfflineBooking.as(manager, {
    stay: { unitId: await unitId("The Nest"), checkIn: `2042-0${1 + (k % 8)}-1${k % 9}`, checkOut: `2042-0${1 + (k % 8)}-2${k % 9}`, adults: 2, childAges: [], bookingType: opts.channel ? "OTA" : "CORPORATE" },
    guest: { name: `Riya Bose ${k}`, phone: `+9192${String(20_000_000 + k++).padStart(8, "0")}` }, ...(opts.channel ? { ota: { channel: opts.channel, reference: `HM${k}` } } : {}), payment: { mode: "on_account" },
  });
  const ci = addDays(opts.checkOut, -2);
  await db().booking.update({ where: { id: r.bookingId }, data: { checkInDate: new Date(`${ci}T00:00:00Z`), checkOutDate: new Date(`${opts.checkOut}T00:00:00Z`), checkInDetails: opts.caretakerCheckedIn ? { completedBy: seed().staff.caretaker.membershipId } : undefined } });
  await db().booking.update({ where: { id: r.bookingId }, data: { status: "CHECKED_IN", checkedInAt: new Date(`${ci}T08:00:00Z`) } });
  await db().booking.update({ where: { id: r.bookingId }, data: { status: "CHECKED_OUT", checkedOutAt: new Date(`${opts.checkOut}T05:00:00Z`) } });
  return r;
}
const alerts = async (kind: string) => (await db().outboxEvent.findMany({ where: { type: "staff.alert" }, select: { bookingId: true, data: true } })).filter((e) => (e.data as { kind: string }).kind === kind);

beforeAll(async () => {
  await saveReviewSettings.as(await staffActor("owner"), {
    reviewRequestDelayDays: 1, reviewLowScore: 3, reviewHighScore: 4, reviewExternalPrompt: "everyone",
    googleReviewUrl: "https://g.page/r/farmfete-test/review", airbnbReviewUrl: "https://www.airbnb.com/users/show/1", bookingComReviewUrl: "",
  });
});

describe("review request and the one-tap link", () => {
  it("the day-after message carries a signed link that opens the form without a login", async () => {
    const today = todayLocal();
    const r = await pastStay({ checkOut: addDays(today, -1) });
    await runGuestJourney();
    const ev = await db().outboxEvent.findFirst({ where: { bookingId: r.bookingId, type: "journey.thank_you" } });
    expect(ev).toBeTruthy();
    await runDispatcher();
    const n = await db().notification.findMany({ where: { bookingId: r.bookingId, templateKey: "guest.thank_you" }, select: { payload: true } });
    expect(n.length).toBeGreaterThan(0);
    const p0 = n[0].payload as { vars?: Record<string, unknown> } & Record<string, unknown>;
    const link = String((p0.vars ?? p0).review_link);
    expect(link).toMatch(/\/review\/[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}$/);
    const token = link.split("/review/")[1];
    const state = await reviewLink(token);
    expect(state).toMatchObject({ state: "open", firstName: "Riya", homes: "The Nest" });
    // tampering fails
    expect((await reviewLink(token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA"))).state).toBe("invalid");
    expect((await reviewLink("not-a-token")).state).toBe("invalid");
  });

  it("not before check-out; and one review per stay", async () => {
    const manager = await staffActor("manager");
    const r = await createOfflineBooking.as(manager, { stay: { unitId: await unitId("The Vanity"), checkIn: "2043-01-10", checkOut: "2043-01-12", adults: 2, childAges: [], bookingType: "CORPORATE" }, guest: { name: "Early Bird", phone: "+919291000001" }, payment: { mode: "on_account" } });
    const { token } = await db().$transaction((tx) => ensureReviewInvite(tx, r.bookingId));
    expect((await reviewLink(token)).state).toBe("early");
    await expect(submitReviewByLink(token, { rating: 5, displayName: "Early B." }, [], storage)).rejects.toThrow(/after check-out/);
  });
});

describe("the form", () => {
  it("a high score: stored with categories, NPS, photos and consent; staff on duty linked; thank-you offers Google (and Airbnb for Airbnb guests)", async () => {
    const r = await pastStay({ checkOut: "2026-10-05", channel: "AIRBNB", caretakerCheckedIn: true });
    const { token } = await db().$transaction((tx) => ensureReviewInvite(tx, r.bookingId));
    const res = await submitReviewByLink(token, {
      rating: 5, categories: { cleanliness: 5, food: 4, staff: 5, location: 5, value: 4, amenities: 4 }, nps: 10, body: "Lovely stay, great food", displayName: "Riya B.", publicationConsent: true,
    }, [photo(), photo()], storage);
    expect(res.low).toBe(false);
    expect(res.thankYou.links.map((l) => l.platform)).toEqual(["GOOGLE", "AIRBNB"]);
    const review = await db().review.findUniqueOrThrow({ where: { id: res.id } });
    expect(review).toMatchObject({ source: "DIRECT", rating: 5, nps: 10, publishState: "AWAITING_APPROVAL", publicationConsent: true });
    expect(review.mediaIds).toHaveLength(2);
    expect(review.contactId).not.toBeNull();
    const team = await db().reviewStaff.findMany({ where: { reviewId: res.id } });
    expect(team.map((t) => t.membershipId)).toContain(seed().staff.caretaker.membershipId);
    // the manager can open the guest's photos; the kitchen can't
    const shot = await reviewPhoto.as(await staffActor("manager"), review.mediaIds[0], storage);
    expect(shot.mimeType).toBe("image/jpeg");
    await expect(reviewPhoto.as(await staffActor("kitchen"), review.mediaIds[0], storage)).rejects.toThrow();
    // the link is spent; opening it again shows the thank-you
    expect((await reviewLink(token)).state).toBe("done");
    await expect(submitReviewByLink(token, { rating: 4, displayName: "Riya" }, [], storage)).rejects.toThrow(/expired|already/);
  });

  it("a low score: private alert to Owner and Manager at once, and a follow-up task", async () => {
    const r = await pastStay({ checkOut: "2026-10-12" });
    const { token } = await db().$transaction((tx) => ensureReviewInvite(tx, r.bookingId));
    const res = await submitReviewByLink(token, { rating: 2, categories: { food: 1, staff: 3 }, nps: 3, body: "Dinner came two hours late, AC was broken", displayName: "Riya", publicationConsent: false }, [], storage);
    expect(res.low).toBe(true);
    const a = (await alerts("review.low_rating")).find((x) => x.bookingId === r.bookingId)!;
    expect((a.data as { roles: string[] }).roles).toEqual(["OWNER_ADMIN", "MANAGER"]);
    expect((a.data as { detail: string }).detail).toMatch(/Food 1★/);
    const review = await db().review.findUniqueOrThrow({ where: { id: res.id }, select: { improvementTaskId: true, state: true, publishState: true } });
    expect(review.state).toBe("ACTION_ASSIGNED");
    expect(review.publishState).toBe("NOT_ELIGIBLE");
    const task = await db().task.findUniqueOrThrow({ where: { id: review.improvementTaskId! } });
    expect(task).toMatchObject({ kind: "FOLLOW_UP", priority: "HIGH", assigneeRole: "MANAGER", bookingId: r.bookingId });
    // with "everyone" the external links are offered on every score (Google's rules on review gating)
    expect(res.thankYou.links.map((l) => l.platform)).toEqual(["GOOGLE"]);
  });

  it("with 'only high scores' the Google link goes only to 4–5 star reviewers", async () => {
    await saveReviewSettings.as(await staffActor("owner"), { reviewRequestDelayDays: 1, reviewLowScore: 3, reviewHighScore: 4, reviewExternalPrompt: "high_scores", googleReviewUrl: "https://g.page/r/farmfete-test/review", airbnbReviewUrl: "", bookingComReviewUrl: "" });
    const r = await pastStay({ checkOut: "2026-10-15" });
    const { token } = await db().$transaction((tx) => ensureReviewInvite(tx, r.bookingId));
    const res = await submitReviewByLink(token, { rating: 3, displayName: "Riya" }, [], storage);
    expect(res.thankYou.links).toHaveLength(0);
    await saveReviewSettings.as(await staffActor("owner"), { reviewRequestDelayDays: 1, reviewLowScore: 3, reviewHighScore: 4, reviewExternalPrompt: "everyone", googleReviewUrl: "https://g.page/r/farmfete-test/review", airbnbReviewUrl: "", bookingComReviewUrl: "" });
    await expect(saveReviewSettings.as(await staffActor("manager"), { reviewRequestDelayDays: 1, reviewLowScore: 3, reviewHighScore: 4, reviewExternalPrompt: "everyone" })).rejects.toThrow();
  });
});

describe("external reviews", () => {
  it("manual entry links a booking; the same review twice is refused", async () => {
    const manager = await staffActor("manager");
    const r = await pastStay({ checkOut: "2026-09-20", caretakerCheckedIn: true });
    const code = (await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { code: true } })).code;
    const input = { source: "GOOGLE" as const, rating: 4, author: "Vikram S", reviewedOn: "2026-09-22", body: "Peaceful place, mosquitoes at night", bookingCode: code };
    await addExternalReview.as(manager, input);
    await expect(addExternalReview.as(manager, input)).rejects.toThrow(/already/);
    const rev = await db().review.findFirstOrThrow({ where: { source: "GOOGLE", authorDisplayName: "Vikram S" } });
    expect(rev.bookingId).toBe(r.bookingId);
    expect(rev.contactId).not.toBeNull();
    expect(await db().reviewStaff.count({ where: { reviewId: rev.id } })).toBeGreaterThan(0);
  });

  it("CSV import from Booking.com (scores out of 10) and Airbnb; duplicates skipped; bad rows reported", async () => {
    const manager = await staffActor("manager");
    const csv = 'Review date,Guest name,Review score,Positive review,Negative review,Reservation number\n2026-08-03,"Shah, Anand",9.2,"Great hosts, ""amazing"" food",Road is bumpy,\n04/08/2026,Meera,6,Nice pool,"AC noisy\nat night",\n,NoDate,8,x,,\n';
    expect(parseCsv(csv)[1][1]).toBe("Shah, Anand");
    const r1 = await importReviewsCsv.as(manager, "BOOKING_COM", csv);
    expect(r1).toMatchObject({ added: 2, duplicates: 0 });
    expect(r1.errors).toEqual([{ line: 4, error: "no date" }]);
    const again = await importReviewsCsv.as(manager, "BOOKING_COM", csv);
    expect(again).toMatchObject({ added: 0, duplicates: 2 });
    const anand = await db().review.findFirstOrThrow({ where: { source: "BOOKING_COM", authorDisplayName: "Shah, Anand" } });
    expect(anand.rating).toBe(5); // 9.2/10 → 5★
    expect(anand.body).toMatch(/Didn't like: Road is bumpy/);
    const meera = await db().review.findFirstOrThrow({ where: { source: "BOOKING_COM", authorDisplayName: "Meera" } });
    expect(meera.rating).toBe(3);
    expect(meera.reviewedAt.toISOString().slice(0, 10)).toBe("2026-08-04");
    const air = await importReviewsCsv.as(manager, "AIRBNB", "date,reviewer,rating,comments,listing\n2026-07-01,Kunal,5,Perfect weekend,The Nest\n");
    expect(air.added).toBe(1);
    expect((await db().review.findFirstOrThrow({ where: { source: "AIRBNB", authorDisplayName: "Kunal" } })).unitId).toBe(await unitId("The Nest"));
    await expect(importReviewsCsv.as(manager, "GOOGLE", "foo,bar\n1,2\n")).rejects.toThrow(/rating and date/);
  });
});

describe("the panel and analytics", () => {
  it("filters, notes, replies, tags, publish rules, resolve", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const low = await reviewList.as(manager, { score: "low", source: "DIRECT" });
    expect(low.rows.length).toBeGreaterThan(0);
    const id = low.rows[0].id;
    await addReviewNote.as(manager, id, "Called the guest; offered 20% off next stay");
    await replyToReview.as(manager, id, "We're sorry about dinner and the AC; both are fixed.");
    await setReviewTags.as(manager, id, ["food delay", "AC", "food delay"]);
    const d = await reviewDetail.as(manager, id);
    expect(d.reviewNotes).toHaveLength(1);
    expect(d.issueTags).toEqual(["food delay", "AC"]);
    expect(d.respondedAt).not.toBeNull();
    await resolveReview.as(manager, id, "Refund of dinner given");
    expect((await db().task.findUniqueOrThrow({ where: { id: d.improvementTask!.id } })).state).toBe("APPROVED");
    // publishing: Owner only, own reviews with consent only
    const consented = (await reviewList.as(manager, { status: "awaiting_publish" })).rows[0];
    await expect(setReviewPublished.as(manager, consented.id, true)).rejects.toThrow();
    await setReviewPublished.as(owner, consented.id, true);
    expect((await db().review.findUniqueOrThrow({ where: { id: consented.id } })).publishState).toBe("PUBLISHED");
    await expect(setReviewPublished.as(owner, id, true)).rejects.toThrow(/didn't agree/);
    const google = await db().review.findFirstOrThrow({ where: { source: "GOOGLE" } });
    await expect(setReviewPublished.as(owner, google.id, true)).rejects.toThrow(/stay on that platform/);
    await setReviewPublished.as(owner, consented.id, false);
    expect((await db().review.findUniqueOrThrow({ where: { id: consented.id } })).publishState).toBe("WITHDRAWN");
    // filters by tag, unit, month
    expect((await reviewList.as(manager, { tag: "AC" })).rows.map((r) => r.id)).toContain(id);
    expect((await reviewList.as(manager, { unitId: await unitId("The Nest"), month: "2026-07" })).rows.some((r) => r.authorDisplayName === "Kunal")).toBe(true);
    await expect(reviewList.as(await staffActor("kitchen"))).rejects.toThrow();
  });

  it("analytics: monthly trend, categories, NPS, response rates, issue tags, staff on duty", async () => {
    const a = await reviewAnalytics.as(await staffActor("manager"), 24);
    expect(a.count).toBeGreaterThan(4);
    expect(a.trend.find((t) => t.month === "2026-08")?.bySource.BOOKING_COM).toBe(4); // (5 + 3) / 2
    expect(a.categories.find((c) => c.key === "food")?.average).toBe(2.5); // 4 and 1
    expect(a.nps).toMatchObject({ promoters: 1, detractors: 1, answers: 2, score: 0 });
    expect(a.responses.replied).toBeGreaterThanOrEqual(1);
    expect(a.responses.lowResolved).toBeGreaterThanOrEqual(1);
    expect(a.tags.find((t) => t.tag === "AC")?.count).toBe(1);
    const caretaker = a.staff.find((s) => s.membershipId === seed().staff.caretaker.membershipId);
    expect(caretaker?.reviews).toBeGreaterThanOrEqual(2);
    expect(a.bySource.some((s) => s.source === "AIRBNB")).toBe(true);
  });

  it("staff on duty includes whoever checked the guest in and finished the stay's tasks", async () => {
    const r = await pastStay({ checkOut: "2026-06-10", caretakerCheckedIn: true });
    await db().task.create({ data: { organizationId: seed().organizationId, propertyId: seed().propertyId, kind: "TURNOVER_CLEAN", title: "Clean", bookingId: r.bookingId, assigneeMembershipId: seed().staff.kitchen.membershipId, state: "SUBMITTED", dueAt: new Date(), originalDueAt: new Date() } });
    const team = await db().$transaction((tx) => staffOnDuty(tx, r.bookingId));
    expect(team).toEqual(expect.arrayContaining([
      { membershipId: seed().staff.caretaker.membershipId, reason: "checked the guest in" },
      { membershipId: seed().staff.kitchen.membershipId, reason: "cleaning" },
    ]));
  });
});
