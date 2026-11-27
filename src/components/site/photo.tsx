import Image from "next/image";
import { cn } from "@/lib/utils";
import type { Img } from "@/server/site/content";
import { motifFor, Plate } from "./plate";

/**
 * A photo if one was uploaded, otherwise an illustrated plate. Always fills its box, so set
 * the size/aspect on the wrapper (e.g. "aspect-[4/5]").
 */
export function Photo({ img, seed, sizes, priority, className, motif }: { img: Img | null | undefined; seed: string; sizes: string; priority?: boolean; className?: string; motif?: Parameters<typeof Plate>[0]["motif"] }) {
  return (
    <div className={cn("relative overflow-hidden bg-haze", className)}>
      {img ? (
        <Image src={img.url} alt={img.alt} fill sizes={sizes} priority={priority} className="object-cover" />
      ) : (
        <Plate seed={seed} motif={motif ?? motifFor(seed)} className="absolute inset-0 size-full" label={`Illustration: ${seed}`} />
      )}
    </div>
  );
}
