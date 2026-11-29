/**
 * @vitest-environment jsdom
 * The printable templates' sample values (QA 2026-11-28 L-24, decision D16):
 * dates come from today, never a fixed 2025 day, the sample addresses are
 * neutral placeholders rather than San Francisco streets, and no template
 * stamps a state it was never told ("Company · CA" on every owner's notice).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import type { TemplatePreviewOptions } from "./template-types";

const { captured } = vi.hoisted(() => ({
	captured: { getPayload: null as null | (() => TemplatePreviewOptions) },
}));
vi.mock("./use-template-pdf", () => ({
	useTemplatePdf: (_key: string, getPayload: () => TemplatePreviewOptions) => {
		captured.getPayload = getPayload;
		return {
			previewUrl: null,
			isGeneratingPreview: false,
			isExporting: false,
			handlePreview: vi.fn(),
			handleExport: vi.fn(),
		};
	},
}));
vi.mock("./template-definition", () => ({
	useTemplateDefinition: (_key: string, baseFields: unknown[]) => ({
		fields: baseFields,
		customFields: [],
		setCustomFields: vi.fn(),
		isSaving: false,
		save: vi.fn(),
	}),
}));
vi.mock("./dynamic-form", () => ({ DynamicForm: () => null }));

import { MaintenanceRequestTemplate } from "./maintenance-request-template.client";
import { PropertyInspectionTemplate } from "./property-inspection-template.client";
import { RentalApplicationTemplate } from "./rental-application-template.client";
import { TenantNoticeTemplate } from "./tenant-notice-template.client";

function payload(): TemplatePreviewOptions {
	const read = captured.getPayload;
	if (!read) throw new Error("the template registered no payload");
	return read();
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(2026, 10, 28, 15, 0, 0)); // November 28, 2026
	captured.getPayload = null;
});

afterEach(() => {
	vi.useRealTimers();
});

describe("the printable templates' sample values", () => {
	it("issues the sample notice today, due four days later", () => {
		render(<TenantNoticeTemplate />);
		const { data, state } = payload();
		expect(data.notice).toMatchObject({
			issueDate: "2026-11-28",
			cureDate: "2026-12-02",
		});
		expect(data.property).toMatchObject({
			address: "123 Main St, Unit 4, Anytown, TX 75001",
		});
		expect(state).toBeUndefined();
	});

	it("dates the sample inspection today", () => {
		render(<PropertyInspectionTemplate />);
		const { data, state, clauses } = payload();
		expect(data.inspection).toMatchObject({ date: "2026-11-28" });
		expect(data.property).toMatchObject({
			address: "123 Main St, Anytown, TX 75001",
		});
		expect(state).toBeUndefined();
		expect(JSON.stringify(clauses)).not.toContain("California");
	});

	it("prefers a visit two days from today on the sample request", () => {
		render(<MaintenanceRequestTemplate />);
		expect(payload().data.request).toMatchObject({
			preferredDate: "2026-11-30",
		});
	});

	it("gives the sample applicant a placeholder address and no state", () => {
		render(<RentalApplicationTemplate />);
		const { data, state } = payload();
		expect(data.applicant).toMatchObject({
			currentAddress: "456 Oak Ave, Anytown, TX 75002",
		});
		expect(state).toBeUndefined();
	});

	it("names no San Francisco street or past year anywhere in a payload", () => {
		for (const Template of [
			TenantNoticeTemplate,
			PropertyInspectionTemplate,
			MaintenanceRequestTemplate,
			RentalApplicationTemplate,
		]) {
			const { unmount } = render(<Template />);
			const text = JSON.stringify(payload());
			expect(text).not.toMatch(/San Francisco|2024-|2025-/);
			unmount();
		}
	});
});
