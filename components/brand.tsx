import { brand, MARK, type Icon as I } from "@/lib/brand";
export const Mark = ({ width = 96, color = "currentColor", label }: { width?: number | string; color?: string; label?: string }) => <svg viewBox="880 84 548 210" width={width} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}><path d={MARK} fill="none" stroke={color} strokeWidth="21" /></svg>;
export const Word = ({ height = 24 }: { height?: number }) => <svg viewBox={`0 0 ${brand.word.w} ${brand.word.h}`} height={height} role="img" aria-label="FarmFete"><path fill="currentColor" fillRule="evenodd" d={brand.word.d} /></svg>;
export const Icon = ({ name }: { name: I }) => <svg className="icon" viewBox={`0 0 ${brand[name].w} ${brand[name].h}`} aria-hidden><path fill="currentColor" fillRule="evenodd" d={brand[name].d} /></svg>;
export const Logo = () => <span style={{ display: "grid", justifyItems: "center", gap: 3 }}><Mark width={58} color="var(--sand)" /><Word height={21} /></span>;
export const Pic = ({ id, alt, small }: { id?: string; alt: string; small?: boolean }) => id
  ? <img src={`/media/${id}`} srcSet={`/media/${id}?s=1 800w, /media/${id} 2000w`} sizes={small ? "(max-width:820px) 100vw, 33vw" : "(max-width:820px) 100vw, 60vw"} alt={alt} loading="lazy" />
  : <span className="blank" aria-hidden><Mark /></span>;
