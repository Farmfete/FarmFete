import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GuestOtpForm } from "@/components/auth/forms";

// access: auth-flow — passwordless guest sign-in (OTP to phone or email).
export default function GuestLogin() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Your FarmFete booking</CardTitle>
          <CardDescription>Sign in with a one-time code. No password needed.</CardDescription>
        </CardHeader>
        <CardContent><GuestOtpForm /></CardContent>
      </Card>
    </main>
  );
}
