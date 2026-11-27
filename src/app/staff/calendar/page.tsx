import { CalendarPage } from "@/components/calendar/calendar-page";

// access: calendarView (inventory.read)
export default function Calendar({ searchParams }: PageProps<"/staff/calendar">) {
  return <CalendarPage base="/staff" searchParams={searchParams} />;
}
