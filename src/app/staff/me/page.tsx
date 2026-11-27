import Link from "next/link";
import { myProfile } from "@/server/me/profile";
import { staffWords } from "@/lib/i18n/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/page-header";
import { SignOutButton } from "@/components/shell/sign-out";

// access: myProfile (people.self)
export default async function Me() {
  const me = await myProfile.page();
  const { w } = await staffWords();
  const props = me.membershipProperties.map((p) => p.property.name);
  return (
    <div className="space-y-4">
      <PageHeader title={me.displayName} subtitle={me.role.name} />
      <Card>
        <CardHeader><CardTitle>{w("me.properties")}</CardTitle><CardDescription>{w("me.propertiesHelp")}</CardDescription></CardHeader>
        <CardContent className="text-base">{props.length ? props.join(", ") : "FarmFete"}</CardContent>
      </Card>
      <Link href="/staff/sop" className="flex min-h-14 items-center justify-between rounded-2xl border-2 bg-card px-4 text-lg font-semibold">{w("me.help")}<span aria-hidden>›</span></Link>
      <SignOutButton />
    </div>
  );
}
