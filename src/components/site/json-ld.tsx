import type { SiteData } from "@/server/site/content";

/** schema.org LodgingBusiness with published reviews and rating, for search results. */
export function LodgingJsonLd({ data, url, fromPaise }: { data: SiteData; url: string; fromPaise: number | null }) {
  const p = data.property;
  const known = p.city !== "To be confirmed";
  const json = {
    "@context": "https://schema.org",
    "@type": "LodgingBusiness",
    "@id": `${url}/#lodging`,
    name: p.name,
    url,
    description: data.pages.home.seoDesc,
    ...(known ? { address: { "@type": "PostalAddress", streetAddress: [p.addressLine1, p.addressLine2].filter(Boolean).join(", "), addressLocality: p.city, addressRegion: p.state, postalCode: p.pincode, addressCountry: "IN" } } : {}),
    ...(p.latitude && p.longitude ? { geo: { "@type": "GeoCoordinates", latitude: p.latitude, longitude: p.longitude } } : {}),
    ...(!p.phone.includes("0000000000") ? { telephone: p.phone } : {}),
    checkinTime: p.checkInTime,
    checkoutTime: p.checkOutTime,
    petsAllowed: data.units.some((u) => u.petsAllowed),
    amenityFeature: data.amenityNames.map((name) => ({ "@type": "LocationFeatureSpecification", name, value: true })),
    ...(fromPaise ? { priceRange: `From ₹${Math.round(fromPaise / 100).toLocaleString("en-IN")} per night` } : {}),
    ...(data.settings.hero ? { image: [data.settings.hero.url.startsWith("http") ? data.settings.hero.url : `${url}${data.settings.hero.url}`] } : {}),
    ...(data.rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: data.rating.average, reviewCount: data.rating.count, bestRating: 5, worstRating: 1 } } : {}),
    review: data.reviews.slice(0, 10).map((r) => ({
      "@type": "Review", author: { "@type": "Person", name: r.author }, reviewBody: r.text,
      reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
      ...(r.publishedAt ? { datePublished: new Date(r.publishedAt).toISOString().slice(0, 10) } : {}),
    })),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(json).replace(/</g, "\\u003c") }} />;
}
