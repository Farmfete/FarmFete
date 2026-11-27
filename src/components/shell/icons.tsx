import {
  BadgeCheck, BedDouble, BookOpen, Building, Calendar, CalendarDays, ClipboardList, House, Sparkles, Tag, Globe, LayoutDashboard, MessageSquare,
  Package, ScrollText, SquareCheck, Sun, User, Users, Utensils, Wallet, Bell, Mail, Plus, Receipt, LifeBuoy, ShoppingBasket, Star, ChefHat, Inbox, Contact, type LucideIcon,
} from "lucide-react";
import type { IconName } from "@/lib/access/nav";

export const ICONS: Record<IconName, LucideIcon> = {
  sun: Sun, bed: BedDouble, "check-square": SquareCheck, wallet: Wallet, user: User, utensils: Utensils,
  "clipboard-list": ClipboardList, package: Package, calendar: Calendar, "message-square": MessageSquare,
  "badge-check": BadgeCheck, "layout-dashboard": LayoutDashboard, users: Users, "book-open": BookOpen,
  "scroll-text": ScrollText, building: Building, "calendar-days": CalendarDays, house: House, sparkles: Sparkles, tag: Tag, globe: Globe, bell: Bell, mail: Mail, plus: Plus, receipt: Receipt, help: LifeBuoy, shopping: ShoppingBasket, chef: ChefHat, inbox: Inbox, contact: Contact, star: Star,
};
