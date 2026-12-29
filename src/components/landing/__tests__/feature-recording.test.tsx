import { existsSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeatureRecording, type RecordingName } from "../feature-recording";

const NAMES: readonly RecordingName[] = [
	"rent-roll",
	"bank-import",
	"deposit",
	"maintenance",
	"documents",
	"schedule-e",
];

let show: (visible: boolean) => void;
const play = vi.fn(() => Promise.resolve());
const pause = vi.fn();

function reduceMotion(matches: boolean) {
	vi.stubGlobal("matchMedia", () => ({ matches }));
}

beforeEach(() => {
	reduceMotion(false);
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
				show = (visible) => callback([{ isIntersecting: visible }]);
			}
			observe() {}
			disconnect() {}
		},
	);
	vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
	vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	play.mockClear();
	pause.mockClear();
});

function renderRecording() {
	const { container } = render(
		<FeatureRecording name="rent-roll" label="Two leases are marked paid." />,
	);
	const video = container.querySelector("video");
	if (!video) throw new Error("no video");
	return video;
}

describe("FeatureRecording", () => {
	it.each(NAMES)("%s has its video and still for each screen", (name) => {
		for (const file of ["desktop.mp4", "desktop.jpg", "phone.mp4", "phone.jpg"])
			expect(existsSync(`public/features/${name}-${file}`)).toBe(true);
	});

	it("plays on screen and pauses off it", () => {
		renderRecording();
		expect(play).not.toHaveBeenCalled();
		show(true);
		expect(play).toHaveBeenCalledTimes(1);
		show(false);
		expect(pause).toHaveBeenCalledTimes(1);
	});

	it("waits for Play when the visitor asked for less motion", () => {
		reduceMotion(true);
		renderRecording();
		show(true);
		expect(play).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: /^Play recording/ }));
		expect(play).toHaveBeenCalledTimes(1);
	});

	it("stays paused once the visitor pauses it", () => {
		const video = renderRecording();
		show(true);
		fireEvent.playing(video);
		fireEvent.click(screen.getByRole("button", { name: /^Pause recording/ }));
		expect(pause).toHaveBeenCalledTimes(1);
		show(true);
		expect(play).toHaveBeenCalledTimes(1);
	});
});
