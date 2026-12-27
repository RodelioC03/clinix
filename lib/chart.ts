import { z } from "zod";
import { isDateKey } from "./clinic";

const text = z.string().trim().max(500);
const required = text.min(1);
const day = z.string().refine(isDateKey, "Enter a valid date.");
const identity = z.object({ id: z.string().min(1).max(100) });
export const allergySchema = identity.extend({
  allergen: required, reaction: text, severity: z.enum(["Unknown", "Mild", "Moderate", "Severe"]),
  status: z.enum(["Active", "Inactive", "Unconfirmed"]), source: required,
});
export const medicationSchema = identity.extend({
  medication: required, strength: text, dose: required, route: required, frequency: required,
  start: day.or(z.literal("")), end: day.or(z.literal("")), status: z.enum(["Active", "Stopped", "Completed"]), prescriber: text,
}).refine((row) => !row.start || !row.end || row.start <= row.end, "End date cannot precede start date.");
export const problemSchema = identity.extend({
  problem: required, code: text, onset: day.or(z.literal("")), status: z.enum(["Active", "Resolved", "Inactive"]),
});
export const resultSchema = identity.extend({
  test: required, value: required, unit: text, range: text, flag: z.enum(["Not flagged", "Normal", "High", "Low", "Critical"]),
  collected: day.or(z.literal("")), reported: day, reportStatus: z.enum(["Preliminary", "Final", "Amended"]),
  report: z.string().trim().max(4000), ownerId: required,
}).refine((row) => !row.collected || row.collected <= row.reported, "Collection date cannot follow result date.");
export const allergyReviewStates = ["Not yet reviewed", "No known allergies", "Reviewed", "Unable to verify"] as const;
type Reviewed = { verifiedAt: string; verifiedBy: string };
export type Allergy = z.infer<typeof allergySchema> & Reviewed;
export type Medication = z.infer<typeof medicationSchema> & Reviewed;
export type Problem = z.infer<typeof problemSchema> & Reviewed;
export type Result = z.infer<typeof resultSchema> & {
  ownerName: string; reviewAt?: string; reviewBy?: string;
  followUp?: { ownerId: string; ownerName: string; due: string; note: string; completedAt?: string; completedBy?: string };
};
export type ClinicalChart = {
  allergies: Allergy[]; medications: Medication[]; problems: Problem[]; results: Result[];
  allergyReview: { status: typeof allergyReviewStates[number]; at?: string; by?: string };
};
const reviewedSchema = { verifiedAt: z.string(), verifiedBy: z.string() };
export const chartSchema = z.object({
  allergies: z.array(allergySchema.extend(reviewedSchema)).default([]),
  medications: z.array(medicationSchema.innerType().extend(reviewedSchema)).default([]),
  problems: z.array(problemSchema.extend(reviewedSchema)).default([]),
  results: z.array(resultSchema.innerType().extend({
    ownerName: z.string(), reviewAt: z.string().optional(), reviewBy: z.string().optional(),
    followUp: z.object({ ownerId: z.string(), ownerName: z.string(), due: day, note: z.string(), completedAt: z.string().optional(), completedBy: z.string().optional() }).optional(),
  })).default([]),
  allergyReview: z.object({ status: z.enum(allergyReviewStates), at: z.string().optional(), by: z.string().optional() }).default({ status: "Not yet reviewed" }),
});
export const emptyChart: ClinicalChart = { allergies: [], medications: [], problems: [], results: [], allergyReview: { status: "Not yet reviewed" } };
export function readChart(value: unknown): ClinicalChart {
  const parsed = chartSchema.safeParse(value);
  return parsed.success ? parsed.data : emptyChart;
}
