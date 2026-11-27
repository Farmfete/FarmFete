import Link from "next/link";
import { Button } from "@/components/ui/button";

// access: public-static
export default function Denied() {
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">You don&apos;t have access to that page</h1>
      <p className="text-sm text-muted-foreground">If you think you should, ask the owner to check your role.</p>
      <Button asChild variant="outline"><Link href="/">Go home</Link></Button>
    </main>
  );
}
