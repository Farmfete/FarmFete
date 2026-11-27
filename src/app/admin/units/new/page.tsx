import { unitForEdit } from "@/server/property/units";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { UnitForm } from "../unit-form";

// access: unitForEdit (property.manage)
export default async function NewUnit() {
  const data = await unitForEdit.page(null);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Add a unit" subtitle="Photos and channel calendars can be added after it's created." />
      <Card><CardContent className="pt-6"><UnitForm data={data} /></CardContent></Card>
    </div>
  );
}
