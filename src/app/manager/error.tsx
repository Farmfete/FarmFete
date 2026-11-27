"use client";

import { ErrorScreen } from "@/components/shell/error-screen";

// access: client error boundary (renders no data)
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} reset={reset} home="/manager/bookings" homeLabel="Bookings" />;
}
