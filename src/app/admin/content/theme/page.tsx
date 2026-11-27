import { themeForEdit } from "@/server/site/cms";
import { fontVariables } from "@/components/site/fonts";
import { ThemeEditor } from "./editor";

// access: themeForEdit (content.manage)
export default async function ThemePage() {
  const { theme, saved, presets } = await themeForEdit.page();
  return (
    <div className={`space-y-4 ${fontVariables}`}>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Colours and fonts for the whole website. Each property has its own theme.
        {saved ? "" : " This property has no saved theme yet, so it uses the default (black and white)."}
      </p>
      <ThemeEditor initial={theme} presets={presets} />
    </div>
  );
}
