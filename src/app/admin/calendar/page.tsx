import { CalendarPage } from "@/components/calendar/calendar-page";

// access: calendarView (inventory.read)
export default function Calendar({ searchParams }: PageProps<"/admin/calendar">) {
  return <CalendarPage base="/admin" searchParams={searchParams} />;
}
