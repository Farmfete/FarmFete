import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StaffLoginForm } from "@/components/auth/forms";

// access: auth-flow — staff sign-in (invite-only accounts; there is no sign-up).
export default function StaffLogin({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>FarmFete staff</CardTitle>
          <CardDescription>Sign in with the email your invite was sent to.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<StaffLoginForm />}>
            <WithNext searchParams={searchParams} />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

async function WithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const next = (await searchParams).next;
  return <StaffLoginForm next={typeof next === "string" ? next : undefined} />;
}
