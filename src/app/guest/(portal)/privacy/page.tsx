import Link from "next/link";
import { guardPage } from "@/lib/access/guard";
import { AccessDenied } from "@/lib/access/errors";
import { RETENTION_EXCEPTIONS } from "@/lib/privacy";
import { erasureAction } from "@/app/actions/privacy";
import { ActionButton } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// access: signed-in guest (guardPage); the download and the request are their own ops
export default async function YourData() {
  await guardPage({}, async ({ actor }) => { if (actor.kind !== "guest") throw new AccessDenied(); });
  return (
    <div className="space-y-4">
      <PageHeader title="Your data" subtitle="What FarmFete holds about you, and your rights under India's Digital Personal Data Protection Act" />
      <Card>
        <CardHeader><CardTitle className="text-base">Download a copy</CardTitle><CardDescription>Your details, bookings, bills, payments, reviews, messages and consents, as a file.</CardDescription></CardHeader>
        { }
        <CardContent><a href="/guest/privacy-export" className="underline">Download my data (JSON)</a></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Ask us to erase your data</CardTitle>
          <CardDescription>We remove your name, phone, email, birthday, ID documents, notes and messages, and close your sign-in. Upcoming stays need to finish (or be cancelled) first. We reply within 30 days.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="font-medium">What we have to keep</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{RETENTION_EXCEPTIONS.map((x) => <li key={x}>{x}</li>)}</ul>
          <ActionButton action={erasureAction} label="Ask for erasure" danger confirm="Ask FarmFete to erase your personal data? You won't be able to sign in afterwards." />
          <p className="text-muted-foreground">To correct something instead, or for any question, write to the Grievance Officer named in the <Link href="/privacy" className="underline">Privacy Policy</Link>.</p>
        </CardContent>
      </Card>
    </div>
  );
}
