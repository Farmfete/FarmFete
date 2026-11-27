import { mealBoard } from "@/server/kitchen/meal-board";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { formatDate } from "@/lib/format/dates";

const MEAL_LABEL = { BREAKFAST: "Breakfast · नाश्ता", LUNCH: "Lunch · दोपहर", SNACKS: "Hi-tea · शाम की चाय", DINNER: "Dinner · रात", BBQ: "BBQ · बारबेक्यू" } as const;

export default async function Meals() {
  const board = await mealBoard.page();
  const byDay = Object.groupBy(board, (m) => m.date);
  return (
    <div className="space-y-4">
      <PageHeader title="Meals" subtitle="Today and tomorrow" />
      {board.length === 0 ? <EmptyState>No meals planned.</EmptyState> : null}
      {Object.entries(byDay).map(([date, rows]) => (
        <section key={date} className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">{formatDate(date)}</h2>
          {rows!.map((m) => (
            <Card key={m.id}>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">{MEAL_LABEL[m.meal]}<Badge variant="outline">{m.stay ?? m.population.toLowerCase()}</Badge></CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>{m.adults} adults{m.children ? `, ${m.children} children` : ""}</p>
                <p className="flex flex-wrap gap-1">{Object.entries(m.diets).map(([k, v]) => <Badge key={k} variant="secondary">{k.replace("_", "-").toLowerCase()} {v}</Badge>)}</p>
                {m.allergies.length ? <p className="font-medium text-destructive">Allergy: {m.allergies.join(", ")}</p> : null}
              </CardContent>
            </Card>
          ))}
        </section>
      ))}
    </div>
  );
}
