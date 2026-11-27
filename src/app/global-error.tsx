"use client";

// access: client error boundary (renders no data)
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 24, textAlign: "center" }}>
        <h1>Something went wrong</h1>
        <p>Please try again. {error.digest ? `Reference: ${error.digest}` : null}</p>
        <button type="button" onClick={reset} style={{ padding: "12px 20px", fontSize: 16 }}>Try again</button>
      </body>
    </html>
  );
}
