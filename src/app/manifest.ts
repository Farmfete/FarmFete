import type { MetadataRoute } from "next";

// access: public-static — PWA manifest for the staff app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FarmFete Staff",
    short_name: "FarmFete",
    description: "Daily work at FarmFete: arrivals, rooms, meals, tasks and cash.",
    start_url: "/staff",
    scope: "/staff",
    display: "standalone",
    background_color: "#fbf8ef",
    theme_color: "#1f5a3d",
    icons: [{ src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
