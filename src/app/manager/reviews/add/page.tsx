import { reviewList } from "@/server/reviews/admin";
import { CATEGORIES, CATEGORY_LABEL } from "@/server/reviews/core";
import { todayLocal } from "@/lib/format/dates";
import { externalReviewAction, importReviewsAction } from "@/app/actions/reviews";
import { ActionForm, Field, Select, TextArea } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReviewTabs } from "@/components/reviews/bits";

const SOURCE_OPTIONS = [{ value: "GOOGLE", label: "Google" }, { value: "AIRBNB", label: "Airbnb" }, { value: "BOOKING_COM", label: "Booking.com" }, { value: "MAKEMYTRIP", label: "MakeMyTrip" }, { value: "OTHER", label: "Other" }];

// access: reviewList (review.read) for the homes; both forms are review.manage
export default async function AddReviews() {
  const r = await reviewList.page({});
  const stars = [{ value: "", label: "—" }, ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n}★` }))];
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Reviews" subtitle="Bring Google, Airbnb and Booking.com reviews in, so every review sits in one place." />
      <ReviewTabs current="/manager/reviews/add" />
      {!r.canManage ? <p className="text-sm text-muted-foreground">You can read reviews; adding them needs the Manager or Owner role.</p> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Type one in</CardTitle><CardDescription>Copy a review from the platform. Add the booking code to link it to the guest and the staff on duty.</CardDescription></CardHeader>
            <CardContent>
              <ActionForm action={externalReviewAction} submitLabel="Add review" resetOnSuccess>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select name="source" label="From" options={SOURCE_OPTIONS} />
                  <Select name="rating" label="Stars" options={stars.slice(1)} />
                  <Field name="author" label="Reviewer's name" required />
                  <Field name="reviewedOn" label="Date" type="date" defaultValue={todayLocal()} required />
                  <Field name="bookingCode" label="Booking code" placeholder="FF-…" hint="Optional" />
                  <Select name="unitId" label="Home" options={[{ value: "", label: "—" }, ...r.units.map((u) => ({ value: u.id, label: u.name }))]} />
                </div>
                <TextArea name="body" label="Review text" rows={4} />
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Category scores, link and reply</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    {CATEGORIES.map((k) => <Select key={k} name={`cat-${k}`} label={CATEGORY_LABEL[k]} options={stars} />)}
                  </div>
                  <div className="mt-3 space-y-3">
                    <Field name="url" label="Link to the review" type="url" />
                    <Field name="externalId" label="Platform's review id" hint="Stops the same review being added twice" />
                    <TextArea name="reply" label="Our reply there" rows={2} />
                  </div>
                </details>
              </ActionForm>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Import a CSV</CardTitle>
              <CardDescription>
                Export reviews from the platform (or a review-export tool) as CSV. Columns are matched by name: date, rating or score, reviewer or guest name, review text or comments, and optionally review id, link, reply, listing and booking code. Booking.com scores out of 10 become stars out of 5. Reviews already here are skipped.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={importReviewsAction} submitLabel="Import" pendingLabel="Importing…" encType="multipart/form-data">
                <Select name="source" label="From" options={SOURCE_OPTIONS} />
                <div className="space-y-1.5 text-sm"><label htmlFor="csv" className="font-medium">CSV file</label><input id="csv" name="file" type="file" accept=".csv,text/csv" required className="block w-full text-sm" /></div>
              </ActionForm>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
