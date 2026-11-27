"use client";

import { ErrorScreen } from "@/components/shell/error-screen";

// access: client error boundary (renders no data)
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} reset={reset} home="/staff" homeLabel="Home" hindi={typeof document !== "undefined" && document.cookie.includes("ff_lang=hi")} />;
}
