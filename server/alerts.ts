import { inArray } from "drizzle-orm";
import { db } from "./db.js";
import { sendAlertEmail } from "./email.js";
import { pushToUser } from "./push.js";
import { users, type Notification } from "../shared/schema.js";

/** The switch in Settings that covers this kind of alert. Approvals, leases and messages always get through. */
const switchFor = (type: string) => type === "rent" || type === "payment" ? "paymentReminders" as const : type.startsWith("maintenance") ? "maintenanceAlerts" as const : undefined;

/**
 * Tell people about notifications that are already saved: on their devices, and
 * by email for landlords, who are the ones with an email switch. Turning a kind
 * of alert off only stops it reaching them; it is still listed in the app.
 * Never throws.
 */
export async function sendAlerts(rows: Notification[]): Promise<void> {
  try {
    const people = new Map((await db.select({
      id: users.id, name: users.name, email: users.email, role: users.role,
      emailNotifications: users.emailNotifications, maintenanceAlerts: users.maintenanceAlerts, paymentReminders: users.paymentReminders,
    }).from(users).where(inArray(users.id, rows.map((row) => row.userId)))).map((person) => [person.id, person]));
    await Promise.all(rows.map(async (row) => {
      const person = people.get(row.userId), covered = switchFor(row.type);
      if (!person || (covered && !person[covered])) return;
      await Promise.all([
        pushToUser(person.id, row),
        person.role === "landlord" && person.emailNotifications ? sendAlertEmail({ to: person.email, name: person.name, title: row.title, message: row.message }) : undefined,
      ]);
    }));
  } catch (error) {
    console.error("Alerts failed:", (error as Error).message);
  }
}
