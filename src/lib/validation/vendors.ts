/**
 * Vendor form validation (A-04): per-field validators for the vendor dialog,
 * attached as each field's `validators.onChange` so a rule renders inline under
 * its field. Values are the dialog's strings; the dialog trims them on save.
 */
import { z } from "zod";
import {
	emailSchema,
	optionalCentsAmountStringSchema,
	optionalPhoneSchema,
} from "./common";

export const vendorFormFieldSchemas = {
	name: z.string().trim().min(1, "Vendor name is required"),
	email: z
		.string()
		.trim()
		.pipe(z.union([z.literal(""), emailSchema])),
	phone: z.string().trim().pipe(optionalPhoneSchema),
	// vendors.hourly_rate is numeric(10,2), nullable.
	hourly_rate: optionalCentsAmountStringSchema,
};
