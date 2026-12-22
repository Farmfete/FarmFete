import type { MetadataRoute } from "next";
export default function sitemap(): MetadataRoute.Sitemap { return ["", "/book", "/stay/papa", "/stay/nest", "/stay/farm", "/events", "/gallery", "/visit", "/policies"].map((p) => ({ url: "https://farmfete.in" + p })); }
