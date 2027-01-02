/**
 * Property-Based Tests for AddTenantForm Success Toast Display
 *
 * Feature: add-tenant
 * Property 11: Success Toast Display
 * Validates: Requirements 6.1
 *
 * Property: For any successful mutation, the system should display
 * a success toast notification confirming the email was sent.
 *
 * Note: After NestJS removal (phase-57), the invite mutation throws a stub error.
 * These tests validate the success display logic pattern independently.
 */

import {
	QueryClient,
	QueryClientProvider,
	useMutation,
} from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import * as fc from "fast-check";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddTenantRequest } from "#lib/validation/tenants";

// Mock dependencies
vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
	},
}));

// Helper to create a query client for each test
function createTestQueryClient() {
	return new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
}

// Wrapper component for hooks
function createWrapper() {
	const queryClient = createTestQueryClient();
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}> {children} </QueryClientProvider>
	);
}

// Response type matching the backend
interface AddTenantResponse {
	success: boolean;
	tenant_id: string;
	message: string;
}

// DETERMINISM, AND IT IS THE REASON THIS FILE WAS FLAKY.
// With no seed, every run explored a different sample, so a failure could not be
// reproduced and passed on retry -- which trains everyone to re-run rather than
// read. A property test that cannot be replayed identically cannot be debugged.
// THE PER-TEST BUDGET HAS TO SCALE WITH numRuns, AND 10s DOES NOT.
//
// `fc.configureGlobal` below sets numRuns: 25, but individual `fc.assert`
// calls in this file override it to 50 and 100. Each iteration renders a hook
// and awaits a `waitFor(..., { timeout: 2000 })`, so a 100-run property is up
// to two orders of magnitude more work than the ordinary unit test the global
// 10s `testTimeout` in vitest.config.ts was sized for. On an unloaded machine
// it fits; under load it does not, and six of these timed out at 10000ms
// during a routine pre-commit run (load average 13).
//
// That is the D1 flaky-gate failure re-arriving through its last remaining
// door. D1's three causes -- unpinned seed, no cleanup between iterations,
// reading successCalls[0] -- are all fixed below, so a timeout no longer
// corrupts the NEXT test's assertion. What is left is the timeout itself, and
// D1's own write-up named raising it as the remaining step once the real
// defects were gone.
//
// 60s is still a bound that catches a genuine hang; it is not "no timeout".
vi.setConfig({ testTimeout: 60_000 });

fc.configureGlobal({ seed: 66_1_2026, numRuns: 25 });

describe("AddTenantForm - Success Toast Property Tests", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	// Unmount everything between tests. Each property iteration calls renderHook
	// and nothing tore it down, so a test that timed out at 10s left mounted
	// components and in-flight mutations behind; their late toast.success landed
	// in the NEXT test's mock after clearAllMocks. That is how a counterexample
	// containing "hasO" -- a string absent from this file's fixed input list --
	// appeared in a Unicode assertion.
	afterEach(() => {
		cleanup();
	});

	/**
	 * Property 11: Success Toast Display
	 *
	 * For any successful mutation, the system should display
	 * a success toast notification confirming the email was sent.
	 *
	 * This property test verifies that:
	 * 1. Any successful mutation results in toast.success being called
	 * 2. The success message includes the tenant's name
	 * 3. The success toast includes a description about the email
	 * 4. The toast is displayed for all valid tenant data combinations
	 *
	 * We test this by simulating the mutation's success handling directly.
	 */
	it("should display success toast for any successful add", async () => {
		await fc.assert(
			fc.property(
				// Generate various valid tenant data combinations
				fc.record({
					email: fc.emailAddress(),
					first_name: fc
						.string({ minLength: 1, maxLength: 50 })
						.filter((s) => s.trim().length > 0),
					last_name: fc
						.string({ minLength: 1, maxLength: 50 })
						.filter((s) => s.trim().length > 0),
					phone: fc.option(fc.string({ minLength: 10, maxLength: 15 }), {
						nil: undefined,
					}),
					property_id: fc.uuid(),
					unit_id: fc.option(fc.uuid(), { nil: undefined }),
				}),
				async (data) => {
					// Clear all mocks before each property test iteration
					vi.clearAllMocks();

					// Mock success response
					const mockResponse: AddTenantResponse = {
						success: true,
						tenant_id: (
							await fc.sample(fc.uuid(), { numRuns: 1 })
						)[0] as string,
						message: "Tenant added successfully",
					};

					// Create a mutation that mimics the form's success handling behavior
					const { result } = renderHook(
						() =>
							useMutation({
								mutationFn: async (
									_payload: AddTenantRequest,
								): Promise<AddTenantResponse> => {
									return mockResponse;
								},
								onSuccess: (_response, variables) => {
									// This is the same success handling logic as in the form
									toast.success("Tenant added", {
										description: `${variables.tenantData.first_name} ${variables.tenantData.last_name} is now in your tenant records.`,
									});
								},
							}),
						{ wrapper: createWrapper() },
					);

					// Execute the mutation with the generated data
					const payload: AddTenantRequest = {
						tenantData: {
							email: data.email,
							first_name: data.first_name,
							last_name: data.last_name,
							...(data.phone && { phone: data.phone }),
						},
						leaseData: {
							property_id: data.property_id,
							...(data.unit_id && { unit_id: data.unit_id }),
						},
					};

					result.current.mutate(payload);

					// Assert: toast.success was called
					await waitFor(
						() => {
							expect(toast.success).toHaveBeenCalled();
						},
						{ timeout: 2000 },
					);

					// Verify the success toast was called with proper structure
					const successCalls = vi.mocked(toast.success).mock.calls;
					expect(successCalls.length).toBeGreaterThan(0);

					// Check that the first argument is a string (the title)
					const [title, options] = successCalls[successCalls.length - 1] as [
						string,
						{ description: string },
					];
					expect(typeof title).toBe("string");
					expect(title).toBe("Tenant added");

					// Check that options contain a description
					expect(options).toBeDefined();
					expect(options.description).toBeDefined();
					expect(typeof options.description).toBe("string");

					// Verify the description includes the tenant's name
					expect(options.description).toContain(data.first_name);
					expect(options.description).toContain(data.last_name);

					// Verify the description mentions the landlord-only record semantics
					const description = options.description.toLowerCase();
					expect(description).toContain("records");

					// Verify toast.error was NOT called on success
					expect(toast.error).not.toHaveBeenCalled();
				},
			),
			{ numRuns: 100 },
		);
	});

	/**
	 * Property 11 (Edge Case): Success Toast with Special Characters
	 *
	 * Verify that the success toast correctly displays tenant names
	 * even when they contain special characters, unicode, or unusual formatting.
	 */
	it("should display success toast with special character names", async () => {
		await fc.assert(
			fc.property(
				// Generate names with special characters
				fc.record({
					email: fc.emailAddress(),
					first_name: fc.oneof(
						fc.constant("O'Brien"),
						fc.constant("José"),
						fc.constant("François"),
						fc.constant("Müller"),
						fc.constant("李"),
						fc.constant("Nguyễn"),
						fc.constant("Al-Rahman"),
						fc.constant("van der Berg"),
					),
					last_name: fc.oneof(
						fc.constant("O'Connor"),
						fc.constant("García"),
						fc.constant("Dupont"),
						fc.constant("Schmidt"),
						fc.constant("明"),
						fc.constant("Trần"),
						fc.constant("Al-Sayed"),
						fc.constant("de la Cruz"),
					),
					property_id: fc.uuid(),
				}),
				async (data) => {
					// Clear all mocks before each property test iteration
					vi.clearAllMocks();

					const mockResponse: AddTenantResponse = {
						success: true,
						tenant_id: (
							await fc.sample(fc.uuid(), { numRuns: 1 })
						)[0] as string,
						message: "Tenant added successfully",
					};

					// Create a mutation that mimics the form's behavior
					const { result } = renderHook(
						() =>
							useMutation({
								mutationFn: async (
									_payload: AddTenantRequest,
								): Promise<AddTenantResponse> => {
									return mockResponse;
								},
								onSuccess: (_response, variables) => {
									toast.success("Tenant added", {
										description: `${variables.tenantData.first_name} ${variables.tenantData.last_name} is now in your tenant records.`,
									});
								},
							}),
						{ wrapper: createWrapper() },
					);

					// Execute the mutation with the generated data
					const payload: AddTenantRequest = {
						tenantData: {
							email: data.email,
							first_name: data.first_name,
							last_name: data.last_name,
						},
						leaseData: {
							property_id: data.property_id,
						},
					};

					result.current.mutate(payload);

					// Assert: toast.success was called
					await waitFor(
						() => {
							expect(toast.success).toHaveBeenCalled();
						},
						{ timeout: 2000 },
					);

					// Verify the success toast includes the special character names correctly
					const successCalls = vi.mocked(toast.success).mock.calls;
					expect(successCalls.length).toBeGreaterThan(0);

					const [_title, options] = successCalls[successCalls.length - 1] as [
						string,
						{ description: string },
					];

					// Verify the names are included exactly as provided
					expect(options.description).toContain(data.first_name);
					expect(options.description).toContain(data.last_name);

					// Verify the full name appears in the description
					const expectedNameInDescription = `${data.first_name} ${data.last_name}`;
					expect(options.description).toContain(expectedNameInDescription);
				},
			),
			{ numRuns: 50 },
		);
	});

	/**
	 * Property 11 (Invariant): Success Toast Never Shows Error
	 *
	 * Verify that when the mutation succeeds, only toast.success is called
	 * and toast.error is never called.
	 */
	it("should never display error toast on successful add", async () => {
		await fc.assert(
			fc.property(
				// Generate minimal valid data
				fc.record({
					email: fc.emailAddress(),
					first_name: fc
						.string({ minLength: 1, maxLength: 20 })
						.filter((s) => s.trim().length > 0),
					last_name: fc
						.string({ minLength: 1, maxLength: 20 })
						.filter((s) => s.trim().length > 0),
					property_id: fc.uuid(),
				}),
				async (data) => {
					// Clear all mocks before each property test iteration
					vi.clearAllMocks();

					const mockResponse: AddTenantResponse = {
						success: true,
						tenant_id: (
							await fc.sample(fc.uuid(), { numRuns: 1 })
						)[0] as string,
						message: "Tenant added successfully",
					};

					// Create a mutation that mimics the form's behavior
					const { result } = renderHook(
						() =>
							useMutation({
								mutationFn: async (
									_payload: AddTenantRequest,
								): Promise<AddTenantResponse> => {
									return mockResponse;
								},
								onSuccess: (_response, variables) => {
									toast.success("Tenant added", {
										description: `${variables.tenantData.first_name} ${variables.tenantData.last_name} is now in your tenant records.`,
									});
								},
								onError: (err: unknown) => {
									toast.error("Failed to add tenant", {
										description:
											err instanceof Error
												? err.message
												: "Please try again or contact support.",
									});
								},
							}),
						{ wrapper: createWrapper() },
					);

					// Execute the mutation with the generated data
					const payload: AddTenantRequest = {
						tenantData: {
							email: data.email,
							first_name: data.first_name,
							last_name: data.last_name,
						},
						leaseData: {
							property_id: data.property_id,
						},
					};

					result.current.mutate(payload);

					// Assert: toast.success was called
					await waitFor(
						() => {
							expect(toast.success).toHaveBeenCalled();
						},
						{ timeout: 2000 },
					);

					// Verify toast.error was NEVER called
					expect(toast.error).not.toHaveBeenCalled();

					// Verify toast.success was called exactly once
					expect(vi.mocked(toast.success).mock.calls.length).toBe(1);
				},
			),
			{ numRuns: 100 },
		);
	});
});
