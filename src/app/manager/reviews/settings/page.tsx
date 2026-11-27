import { reviewSettings } from "@/server/reviews/admin";
import { currentActor } from "@/lib/access/guard";
import { reviewSettingsAction } from "@/app/actions/reviews";
import { ActionForm, Field, Select } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReviewTabs } from "@/components/reviews/bits";

// access: reviewSettings (review.read); saving is property.manage (Owner)
export default async function ReviewSettings() {
  const s = await reviewSettings.page();
  const actor = await currentActor();
  const canEdit = actor.kind === "staff" && actor.permissions.has("property.manage");
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Reviews" subtitle="When guests are asked, what counts as a low score, and where else they can review." />
      <ReviewTabs current="/manager/reviews/settings" />
      <Card>
        <CardHeader><CardTitle>Review settings</CardTitle>{canEdit ? null : <CardDescription>Only the Owner can change these.</CardDescription>}</CardHeader>
        <CardContent>
          <fieldset disabled={!canEdit}>
            <ActionForm action={reviewSettingsAction} submitLabel="Save settings">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field name="reviewRequestDelayDays" label="Ask after check-out (days)" type="number" min={0} max={14} defaultValue={s.reviewRequestDelayDays} />
                <Field name="reviewLowScore" label="Low score: at or below" type="number" min={1} max={4} defaultValue={s.reviewLowScore} hint="Alerts Owner and Manager, opens a task" />
                <Field name="reviewHighScore" label="High score: at or above" type="number" min={2} max={5} defaultValue={s.reviewHighScore} />
              </div>
              <Field name="googleReviewUrl" label="Google review link" type="url" defaultValue={s.googleReviewUrl ?? ""} hint="From Google Business Profile: Ask for reviews" />
              <Field name="airbnbReviewUrl" label="Airbnb listing link" type="url" defaultValue={s.airbnbReviewUrl ?? ""} hint="Offered only to guests who booked on Airbnb" />
              <Field name="bookingComReviewUrl" label="Booking.com link" type="url" defaultValue={s.bookingComReviewUrl ?? ""} hint="Offered only to guests who booked on Booking.com" />
              <Select
                name="reviewExternalPrompt" label="Who sees the Google / Airbnb / Booking.com buttons after reviewing" defaultValue={s.reviewExternalPrompt}
                options={[{ value: "everyone", label: "Every guest (recommended)" }, { value: "high_scores", label: "Only guests who gave a high score" }]}
              />
              <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                Google&apos;s review policy doesn&apos;t allow asking only happy guests for reviews (&ldquo;review gating&rdquo;); listings can be penalised and reviews removed. Airbnb and Booking.com have similar rules. Low scores still reach you privately and open a follow-up task either way.
              </p>
            </ActionForm>
          </fieldset>
        </CardContent>
      </Card>
    </div>
  );
}
