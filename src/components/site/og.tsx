import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

export const OG_SIZE = { width: 1200, height: 630 };

/** Brand card for link previews: name + one line, over the hills. Uses the site's display face. */
export async function ogImage(title: string, line: string) {
  const font = await readFile(path.join(process.cwd(), "node_modules/@fontsource/young-serif/files/young-serif-latin-400-normal.woff"));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: 72, background: "linear-gradient(180deg,#f3d9a6 0%,#e8a13a 38%,#4c6a45 62%,#1d3523 100%)", color: "#f5f3e6", fontFamily: "Young Serif" }}>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 260, background: "#1d3523", borderTopLeftRadius: "60% 40%", borderTopRightRadius: "45% 30%", display: "flex" }} />
        <div style={{ fontSize: 30, opacity: 0.85, display: "flex" }}>FarmFete</div>
        <div style={{ fontSize: 76, lineHeight: 1.05, maxWidth: 980, display: "flex" }}>{title}</div>
        <div style={{ fontSize: 30, marginTop: 20, opacity: 0.85, display: "flex" }}>{line}</div>
      </div>
    ),
    { ...OG_SIZE, fonts: [{ name: "Young Serif", data: font, weight: 400, style: "normal" }] },
  );
}
