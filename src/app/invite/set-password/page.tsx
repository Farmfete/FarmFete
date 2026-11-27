import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SetPasswordForm } from "@/components/auth/forms";

// access: auth-flow — the invite link signed the user in; they set a password here.
export default function SetPassword() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Welcome to FarmFete</CardTitle>
          <CardDescription>Choose a password for your staff account.</CardDescription>
        </CardHeader>
        <CardContent><SetPasswordForm /></CardContent>
      </Card>
    </main>
  );
}
