/** Approved imports (Admin → Import data) are written here, outside the Owner's short request. */
export { runApprovedImports } from "@/server/imports/commit";
import { runApprovedImports } from "@/server/imports/commit";

export const IMPORT_JOBS = {
  imports: { everyMinutes: 1, run: () => runApprovedImports() },
} as const;
