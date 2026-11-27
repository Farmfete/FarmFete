import { LogOut } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";

export function SignOutButton({ className, label = "Sign out" }: { className?: string; label?: string }) {
  return (
    <form action={signOut}>
      <Button type="submit" variant="ghost" size="sm" className={className}>
        <LogOut aria-hidden /> {label}
      </Button>
    </form>
  );
}
