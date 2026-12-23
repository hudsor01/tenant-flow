import { describe, expect, it } from "vitest";
import {
	addTenantRequestSchema,
	addTenantSchema,
	bulkDeleteTenantsSchema,
	emergencyContactSchema,
	tenantEditSchema,
	tenantFormSchema,
	tenantInputSchema,
	tenantQuerySchema,
	tenantStatusSchema,
	tenantUpdateSchema,
	tenantVerificationSchema,
} from "../tenants";

const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";
const VALID_UUID_2 = "660e8400-e29b-41d4-a716-446655440000";

describe("tenantStatusSchema", () => {
	it("accepts valid statuses", () => {
		for (const s of ["active", "inactive", "pending", "SUSPENDED", "DELETED"])
			expect(tenantStatusSchema.safeParse(s).success).toBe(true);
	});
	it("rejects invalid status", () => {
		expect(tenantStatusSchema.safeParse("banned").success).toBe(false);
	});
});
describe("tenantInputSchema", () => {
	// Landlord-only mode: tenants are data records, never auth users
	const v = { first_name: "Jane", last_name: "Doe", email: "jane@example.com" };
	it("accepts minimal valid input", () => {
		expect(tenantInputSchema.safeParse(v).success).toBe(true);
	});
	it("accepts empty object (all fields optional)", () => {
		expect(tenantInputSchema.safeParse({}).success).toBe(true);
	});
	it("accepts input with all optional fields", () => {
		expect(
			tenantInputSchema.safeParse({
				...v,
				owner_user_id: VALID_UUID,
				phone: "5551234567",
				status: "active",
				date_of_birth: "1990-01-15",
				emergency_contact_name: "Jane Doe",
				emergency_contact_phone: "5551234567",
				emergency_contact_relationship: "Spouse",
				identity_verified: true,
				ssn_last_four: "1234",
			}).success,
		).toBe(true);
	});
	it("rejects ssn_last_four with wrong format", () => {
		expect(
			tenantInputSchema.safeParse({ ...v, ssn_last_four: "12" }).success,
		).toBe(false);
		expect(
			tenantInputSchema.safeParse({ ...v, ssn_last_four: "abcd" }).success,
		).toBe(false);
	});
	it("accepts valid ssn_last_four", () => {
		expect(
			tenantInputSchema.safeParse({ ...v, ssn_last_four: "9876" }).success,
		).toBe(true);
	});
	it("rejects emergency_contact_name exceeding 100 chars", () => {
		expect(
			tenantInputSchema.safeParse({
				...v,
				emergency_contact_name: "x".repeat(101),
			}).success,
		).toBe(false);
	});
	it("rejects invalid status", () => {
		expect(
			tenantInputSchema.safeParse({ ...v, status: "banned" }).success,
		).toBe(false);
	});
});
describe("tenantUpdateSchema", () => {
	it("accepts partial update", () => {
		expect(
			tenantUpdateSchema.safeParse({ identity_verified: true }).success,
		).toBe(true);
	});
	it("accepts empty object", () => {
		expect(tenantUpdateSchema.safeParse({}).success).toBe(true);
	});
	it("accepts update with optional id", () => {
		expect(
			tenantUpdateSchema.safeParse({ id: VALID_UUID, identity_verified: false })
				.success,
		).toBe(true);
	});
});
describe("tenantQuerySchema", () => {
	it("accepts empty query with defaults", () => {
		const r = tenantQuerySchema.safeParse({});
		expect(r.success).toBe(true);
		if (r.success) {
			expect(r.data.page).toBe(1);
			expect(r.data.limit).toBe(20);
			expect(r.data.sort_order).toBe("asc");
		}
	});
	it("rejects limit exceeding 100", () => {
		expect(tenantQuerySchema.safeParse({ limit: 200 }).success).toBe(false);
	});
});
describe("addTenantSchema", () => {
	const v = {
		email: "tenant@example.com",
		first_name: "John",
		last_name: "Doe",
	};
	it("accepts valid invitation", () => {
		expect(addTenantSchema.safeParse(v).success).toBe(true);
	});
	it("rejects missing email", () => {
		const { email: _, ...r } = v;
		expect(addTenantSchema.safeParse(r).success).toBe(false);
	});
	it("rejects invalid email", () => {
		expect(
			addTenantSchema.safeParse({ ...v, email: "bad-email" }).success,
		).toBe(false);
	});
	it("rejects missing first_name", () => {
		const { first_name: _, ...r } = v;
		expect(addTenantSchema.safeParse(r).success).toBe(false);
	});
	it("rejects empty first_name", () => {
		expect(addTenantSchema.safeParse({ ...v, first_name: "" }).success).toBe(
			false,
		);
	});
	it("rejects missing last_name", () => {
		const { last_name: _, ...r } = v;
		expect(addTenantSchema.safeParse(r).success).toBe(false);
	});
	it("accepts optional property_id and unit_id", () => {
		expect(
			addTenantSchema.safeParse({
				...v,
				property_id: VALID_UUID,
				unit_id: VALID_UUID_2,
			}).success,
		).toBe(true);
	});
	it("accepts optional phone", () => {
		expect(
			addTenantSchema.safeParse({ ...v, phone: "5551234567" }).success,
		).toBe(true);
	});
});
describe("addTenantRequestSchema", () => {
	const v = {
		tenantData: {
			email: "tenant@example.com",
			first_name: "John",
			last_name: "Doe",
		},
	};
	it("accepts valid request", () => {
		expect(addTenantRequestSchema.safeParse(v).success).toBe(true);
	});
	it("accepts with leaseData", () => {
		expect(
			addTenantRequestSchema.safeParse({
				...v,
				leaseData: { property_id: VALID_UUID, unit_id: VALID_UUID_2 },
			}).success,
		).toBe(true);
	});
	it("rejects missing tenantData", () => {
		expect(addTenantRequestSchema.safeParse({}).success).toBe(false);
	});
	it("rejects missing email in tenantData", () => {
		expect(
			addTenantRequestSchema.safeParse({
				tenantData: { first_name: "John", last_name: "Doe" },
			}).success,
		).toBe(false);
	});
});
describe("emergencyContactSchema", () => {
	it("accepts valid emergency contact", () => {
		expect(
			emergencyContactSchema.safeParse({
				name: "Jane Doe",
				phone: "5551234567",
				relationship: "Spouse",
			}).success,
		).toBe(true);
	});
	it("rejects missing name", () => {
		expect(
			emergencyContactSchema.safeParse({
				phone: "5551234567",
				relationship: "Spouse",
			}).success,
		).toBe(false);
	});
	it("rejects empty name", () => {
		expect(
			emergencyContactSchema.safeParse({
				name: "",
				phone: "5551234567",
				relationship: "Spouse",
			}).success,
		).toBe(false);
	});
	it("rejects missing phone", () => {
		expect(
			emergencyContactSchema.safeParse({
				name: "Jane Doe",
				relationship: "Spouse",
			}).success,
		).toBe(false);
	});
});
const CONTACT = {
	first_name: "Jane",
	last_name: "Doe",
	email: "jane@example.com",
	phone: "",
};
describe("tenantEditSchema (TEN-05, L-14)", () => {
	it("accepts all-empty values (owner clears every field)", () => {
		expect(
			tenantEditSchema.safeParse({
				...CONTACT,
				emergency_contact_name: "",
				emergency_contact_phone: "",
				emergency_contact_relationship: "",
			}).success,
		).toBe(true);
	});
	it("accepts a name-only edit (phone + relationship empty)", () => {
		expect(
			tenantEditSchema.safeParse({
				...CONTACT,
				emergency_contact_name: "Jane",
				emergency_contact_phone: "",
				emergency_contact_relationship: "",
			}).success,
		).toBe(true);
	});
	it("accepts a valid non-empty phone", () => {
		expect(
			tenantEditSchema.safeParse({
				...CONTACT,
				emergency_contact_name: "Jane",
				emergency_contact_phone: "555-123-4567",
				emergency_contact_relationship: "Spouse",
			}).success,
		).toBe(true);
	});
	it("rejects a non-empty phone that is too short", () => {
		expect(
			tenantEditSchema.safeParse({
				...CONTACT,
				emergency_contact_name: "",
				emergency_contact_phone: "123",
				emergency_contact_relationship: "",
			}).success,
		).toBe(false);
	});
	it("rejects a name over 100 chars", () => {
		expect(
			tenantEditSchema.safeParse({
				...CONTACT,
				emergency_contact_name: "x".repeat(101),
				emergency_contact_phone: "",
				emergency_contact_relationship: "",
			}).success,
		).toBe(false);
	});
	it("requires the tenant's names, and a valid email unless it is blank", () => {
		const empty = {
			emergency_contact_name: "",
			emergency_contact_phone: "",
			emergency_contact_relationship: "",
		};
		const r = tenantEditSchema.safeParse({
			...empty,
			first_name: " ",
			last_name: "",
			email: "not-an-email",
			phone: "",
		});
		expect(r.success).toBe(false);
		if (!r.success)
			expect(
				Object.fromEntries(
					r.error.issues.map((i) => [i.path.join("."), i.message]),
				),
			).toEqual({
				first_name: "First name is required",
				last_name: "Last name is required",
				email: "Enter a valid email address",
			});
	});
	it("accepts a tenant with no email", () => {
		const blank = tenantEditSchema.safeParse({
			first_name: "Ana",
			last_name: "Diaz",
			email: " ",
			phone: "",
			emergency_contact_name: "",
			emergency_contact_phone: "",
			emergency_contact_relationship: "",
		});
		expect(blank.success).toBe(true);
	});
	it("accepts an empty phone or a valid one, never a short one (L-14)", () => {
		const empty = {
			emergency_contact_name: "",
			emergency_contact_phone: "",
			emergency_contact_relationship: "",
		};
		expect(tenantEditSchema.safeParse({ ...CONTACT, ...empty }).success).toBe(
			true,
		);
		expect(
			tenantEditSchema.safeParse({
				...CONTACT,
				...empty,
				phone: "555-123-4567",
			}).success,
		).toBe(true);
		expect(
			tenantEditSchema.safeParse({ ...CONTACT, ...empty, phone: "123" })
				.success,
		).toBe(false);
	});
	it("rejects a relationship over 50 chars", () => {
		expect(
			tenantEditSchema.safeParse({
				...CONTACT,
				emergency_contact_name: "",
				emergency_contact_phone: "",
				emergency_contact_relationship: "x".repeat(51),
			}).success,
		).toBe(false);
	});
});
describe("tenantVerificationSchema", () => {
	it("accepts valid verification", () => {
		expect(
			tenantVerificationSchema.safeParse({ identity_verified: true }).success,
		).toBe(true);
	});
	it("accepts with optional date", () => {
		expect(
			tenantVerificationSchema.safeParse({
				identity_verified: true,
				verification_date: "2026-03-01",
			}).success,
		).toBe(true);
	});
	it("rejects missing identity_verified", () => {
		expect(tenantVerificationSchema.safeParse({}).success).toBe(false);
	});
});
describe("bulkDeleteTenantsSchema", () => {
	it("accepts array of valid UUIDs", () => {
		expect(
			bulkDeleteTenantsSchema.safeParse({ ids: [VALID_UUID, VALID_UUID_2] })
				.success,
		).toBe(true);
	});
	it("rejects empty ids array", () => {
		expect(bulkDeleteTenantsSchema.safeParse({ ids: [] }).success).toBe(false);
	});
	it("rejects ids exceeding 100", () => {
		expect(
			bulkDeleteTenantsSchema.safeParse({
				ids: Array.from({ length: 101 }, () => VALID_UUID),
			}).success,
		).toBe(false);
	});
});
describe("tenantFormSchema", () => {
	it("accepts landlord-managed form data (tenants are records, not users)", () => {
		expect(
			tenantFormSchema.safeParse({
				first_name: "Jane",
				last_name: "Doe",
				email: "jane@example.com",
			}).success,
		).toBe(true);
	});
	it("accepts empty object (all fields optional in landlord-only mode)", () => {
		expect(tenantFormSchema.safeParse({}).success).toBe(true);
	});
});
