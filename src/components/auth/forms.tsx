"use client";

import { useActionState } from "react";
import { acceptInvite, requestGuestOtp, signInStaff, verifyGuestOtp, type FormState } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function Status({ state }: { state: FormState }) {
  if (state?.error) return <p role="alert" className="text-sm text-destructive">{state.error}</p>;
  if (state?.message) return <p role="status" className="text-sm text-muted-foreground">{state.message}</p>;
  return null;
}

export function StaffLoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(signInStaff, undefined);
  return (
    <form action={action} className="space-y-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <Status state={state} />
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}

export function SetPasswordForm() {
  const [state, action, pending] = useActionState(acceptInvite, undefined);
  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Confirm password</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </div>
      <Status state={state} />
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Saving…" : "Set password and continue"}</Button>
    </form>
  );
}

export function GuestOtpForm({ next }: { next?: string }) {
  const [requested, request, requesting] = useActionState(requestGuestOtp, undefined);
  const [verified, verify, verifying] = useActionState(verifyGuestOtp, undefined);
  const identifier = verified?.identifier ?? requested?.identifier;
  if (!identifier) {
    return (
      <form action={request} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="identifier">Mobile number or email</Label>
          <Input id="identifier" name="identifier" inputMode="email" autoComplete="tel" placeholder="98765 43210 or you@example.com" required />
          <p className="text-xs text-muted-foreground">Use the details you booked with. We&apos;ll send a one-time code.</p>
        </div>
        <Status state={requested} />
        <Button type="submit" className="w-full" disabled={requesting}>{requesting ? "Sending…" : "Send code"}</Button>
      </form>
    );
  }
  return (
    <form action={verify} className="space-y-4">
      <input type="hidden" name="identifier" value={identifier} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Status state={requested} />
      <div className="space-y-2">
        <Label htmlFor="token">6-digit code</Label>
        <Input id="token" name="token" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
      </div>
      <Status state={verified} />
      <Button type="submit" className="w-full" disabled={verifying}>{verifying ? "Checking…" : "Sign in"}</Button>
    </form>
  );
}
