import { z } from "zod";
import { BUILDING_TYPES, FACILITIES, FIRST_YEAR, isPhone, lastYear, MAX_FLOORS, STATES } from "./places.js";

/** What the server accepts for a property. Kept apart from places.ts so pages don't load it. */
const keys = <T extends object>(from: T) => Object.keys(from) as [keyof T & string, ...(keyof T & string)[]];
/** Left out means "don't change it". Blank means "nothing here". */
const maybe = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((value) => (typeof value === "string" && !value.trim() ? null : value), schema.nullable().optional()).optional();
const text = (name: string, max: number) => maybe(z.string().trim().max(max, `Keep the ${name} under ${max} characters`));
const whole = (message: string, min: number, max: () => number) => maybe(z.coerce.number({ message }).int(message).refine((value) => value >= min && value <= max(), message));
export const phoneField = maybe(z.string().trim().refine(isPhone, "Enter a full phone number, such as 0803 000 0000"));

export const propertyFields = {
  name: z.string({ message: "Enter a name" }).trim().min(1, "Enter a name").max(200, "Keep the name under 200 characters"),
  address: z.string({ message: "Enter the street address" }).trim().min(1, "Enter the street address").max(500, "Keep the address under 500 characters"),
  region: z.string().trim().max(100, "Keep the area under 100 characters"),
  state: maybe(z.enum(STATES, { message: "Choose a state from the list" })),
  city: text("city or town", 100),
  landmark: text("landmark", 200),
  buildingType: maybe(z.enum(keys(BUILDING_TYPES), { message: "Choose a building type from the list" })),
  floors: whole(`Floors must be between 1 and ${MAX_FLOORS}`, 1, () => MAX_FLOORS),
  yearBuilt: whole("Enter the year as four digits, such as 2012", FIRST_YEAR, lastYear),
  facilities: z.array(z.enum(keys(FACILITIES), { message: "Choose facilities from the list" })).transform((all) => Array.from(new Set(all))).optional(),
  caretakerName: text("caretaker's name", 200),
  caretakerPhone: phoneField,
  description: text("description", 5000),
};
