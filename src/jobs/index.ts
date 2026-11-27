import { JOBS as AVAILABILITY_JOBS } from "./availability";
import { NOTIFICATION_JOBS } from "./notifications";
import { PAYMENT_JOBS } from "./payments";
import { CRM_JOBS } from "./crm";
import { BOOKS_JOBS } from "./books";
import { OWNER_REPORT_JOBS } from "./owner-report";
import { PRIVACY_JOBS } from "./privacy";
import { WEEKLY_EXPORT_JOBS } from "./weekly-export";
import { IMPORT_JOBS } from "./imports";

/** Every background job, by name (/api/cron/<name> and the local worker). */
export const JOBS = { ...AVAILABILITY_JOBS, ...PAYMENT_JOBS, ...NOTIFICATION_JOBS, ...CRM_JOBS, ...BOOKS_JOBS, ...OWNER_REPORT_JOBS, ...PRIVACY_JOBS, ...WEEKLY_EXPORT_JOBS, ...IMPORT_JOBS } as const;
