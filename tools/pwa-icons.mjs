// Renders the PWA icons from public/icons/icon.svg: 192 and 512 ("any"), a full-bleed 512
// "maskable" (leaf inside the 80% safe zone), and the 180px Apple touch icon.
// Run: node tools/pwa-icons.mjs
import { readFileSync } from "node:fs";
import sharp from "sharp";

const svg = readFileSync("public/icons/icon.svg", "utf8").trim();
const leaf = svg.replace(/<rect[^>]*\/>/, "");
// maskable: square background, artwork scaled into the central 80% so any mask shape keeps it whole
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#1f5a3d"/><g transform="translate(51.2 51.2) scale(0.8)">${leaf.replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g></svg>`;
const apple = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#1f5a3d"/>${leaf.replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg>`;
for (const [src, size, out] of [[svg, 192, "icon-192.png"], [svg, 512, "icon-512.png"], [maskable, 512, "maskable-512.png"], [apple, 180, "apple-touch-icon.png"]]) {
  await sharp(Buffer.from(src), { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/icons/${out}`);
  console.log("wrote", out);
}
