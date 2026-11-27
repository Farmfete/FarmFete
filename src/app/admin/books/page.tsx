import { redirect } from "next/navigation";

// access: shell — the books moved to Accounts (/manager/accounts), which guards each page.
export default function Books() {
  redirect("/manager/accounts/reports");
}
