import Link from "next/link";
import { myStay } from "@/server/guest/self-service";
import { PageHeader } from "@/components/shell/page-header";
import { ChangeForm } from "@/components/guest/change-form";

export default async function Change({ params }: PageProps<"/guest/b/[code]/change">) {
  const { code } = await params;
  const s = await myStay.page(code);
  return (
    <>
      <PageHeader title="Request a change" subtitle={s.code} />
      {["CONFIRMED", "PRE_ARRIVAL"].includes(s.status)
        ? <ChangeForm code={s.code} stay={s.stay} addOns={s.addOns} />
        : <p>This booking can&apos;t be changed online. <Link className="underline" href={`/guest/b/${s.code}`}>Back</Link></p>}
    </>
  );
}
