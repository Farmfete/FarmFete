import "server-only";
import { Body, Container, Head, Hr, Html, Link, Preview, Section, Text } from "@react-email/components";
import { render } from "@react-email/render";

/**
 * The one email layout (React Email). Admin-edited template text is rendered to safe HTML
 * blocks (src/lib/notify/render.ts) and placed in this frame, so every email looks like
 * FarmFete whatever the wording, and renders well in Gmail and Outlook.
 */
const C = { field: "#2e5134", ivory: "#f5f3e6", ink: "#1e2b45", muted: "#5b6478" };

function GuestEmail({ preview, blocks, footer, siteUrl, unsubscribe }: { preview: string; blocks: string[]; footer: string; siteUrl: string; unsubscribe?: string | null }) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: C.ivory, margin: 0, padding: "24px 0", fontFamily: "'Hanken Grotesk', Helvetica, Arial, sans-serif", color: C.ink }}>
        <Container style={{ maxWidth: 560, backgroundColor: "#ffffff", borderRadius: 8, overflow: "hidden" }}>
          <Section style={{ backgroundColor: C.field, padding: "20px 28px" }}>
            <Text style={{ margin: 0, color: C.ivory, fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 24 }}>FarmFete</Text>
          </Section>
          <Section style={{ padding: "24px 28px", fontSize: 16, lineHeight: "24px" }}>
            {blocks.map((b, i) => <div key={i} style={{ marginBottom: 16 }} dangerouslySetInnerHTML={{ __html: b }} />)}
          </Section>
          <Hr style={{ borderColor: "#e6e3d6", margin: 0 }} />
          <Section style={{ padding: "16px 28px" }}>
            <Text style={{ margin: 0, fontSize: 13, lineHeight: "20px", color: C.muted }}>
              {footer} · <Link href={siteUrl} style={{ color: C.field }}>{siteUrl.replace(/^https?:\/\//, "")}</Link>
              {unsubscribe ? <> · <Link href={unsubscribe} style={{ color: C.muted }}>Unsubscribe</Link></> : null}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export async function renderEmail(args: { preview: string; blocks: string[]; footer: string; siteUrl: string; unsubscribe?: string | null }): Promise<string> {
  return render(<GuestEmail {...args} />);
}

/** A price table for email (the text form is used for WhatsApp/SMS). */
export function priceTableHtml(rows: { label: string; amount: string; muted?: boolean; strong?: boolean }[]): string {
  const tr = rows.map((r) => `<tr><td style="padding:6px 0;border-bottom:1px solid #eeeadb;${r.muted ? "color:#5b6478;" : ""}${r.strong ? "font-weight:700;" : ""}">${r.label}</td><td style="padding:6px 0;border-bottom:1px solid #eeeadb;text-align:right;white-space:nowrap;${r.muted ? "color:#5b6478;" : ""}${r.strong ? "font-weight:700;" : ""}">${r.amount}</td></tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:15px">${tr}</table>`;
}
