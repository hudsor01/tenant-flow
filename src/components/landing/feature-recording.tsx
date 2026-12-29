"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "#components/ui/button";
import { cn } from "#lib/utils";

/** The recordings in `public/features`, each as `<name>-{desktop,phone}.{mp4,jpg}`. */
export type RecordingName =
	| "rent-roll"
	| "bank-import"
	| "deposit"
	| "maintenance"
	| "documents"
	| "schedule-e";

interface FeatureRecordingProps {
	name: RecordingName;
	/** What the recording shows: its caption, so the still needs no alt text. */
	label: string;
	/** Load the still at once: the recording at the top of the page. */
	priority?: boolean;
	className?: string;
}

/**
 * A silent screen recording of the app with sample data. Its first frame is
 * in the server's HTML; the video loads once half of it is on screen, plays
 * while it stays there, and pauses when it leaves. Someone who asked for less
 * motion sees the still until they press Play, and a pause pressed here holds
 * (WCAG 2.2.2). Phones get the app as recorded on a phone.
 */
export function FeatureRecording({
	name,
	label,
	priority = false,
	className,
}: FeatureRecordingProps) {
	const videoRef = useRef<HTMLVideoElement>(null);
	const heldRef = useRef(false);
	const [playing, setPlaying] = useState(false);
	const [started, setStarted] = useState(false);

	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		heldRef.current = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;
		const observer = new IntersectionObserver(
			(entries) => {
				const visible = entries.at(-1)?.isIntersecting ?? false;
				if (!visible) video.pause();
				// A browser may refuse to autoplay; the still and Play remain.
				else if (!heldRef.current) video.play()?.catch(() => {});
			},
			{ threshold: 0.5 },
		);
		observer.observe(video);
		return () => observer.disconnect();
	}, []);

	const toggle = () => {
		const video = videoRef.current;
		if (!video) return;
		heldRef.current = playing;
		if (playing) video.pause();
		else video.play()?.catch(() => {});
	};

	const source = `/features/${name}`;

	return (
		<figure className={cn("m-0 w-full", className)}>
			<div className="relative aspect-780/1280 overflow-hidden rounded-xl border border-border bg-muted shadow-lg sm:aspect-1600/1062">
				<picture>
					<source media="(max-width: 639px)" srcSet={`${source}-phone.jpg`} />
					<img
						src={`${source}-desktop.jpg`}
						alt=""
						width={1600}
						height={1062}
						loading={priority ? "eager" : "lazy"}
						className="absolute inset-0 size-full object-cover"
					/>
				</picture>
				<video
					ref={videoRef}
					muted
					loop
					playsInline
					preload="none"
					aria-hidden="true"
					tabIndex={-1}
					onPlaying={() => {
						setStarted(true);
						setPlaying(true);
					}}
					onPause={() => setPlaying(false)}
					className={cn(
						"absolute inset-0 size-full object-cover",
						!started && "opacity-0",
					)}
				>
					<source
						media="(max-width: 639px)"
						src={`${source}-phone.mp4`}
						type="video/mp4"
					/>
					<source src={`${source}-desktop.mp4`} type="video/mp4" />
				</video>
			</div>
			<figcaption className="mt-3 flex items-center gap-3 text-sm text-muted-foreground">
				<Button
					variant="outline"
					size="icon"
					onClick={toggle}
					aria-label={`${playing ? "Pause" : "Play"} recording: ${label}`}
					className="shrink-0"
				>
					{playing ? (
						<Pause aria-hidden="true" className="size-4" />
					) : (
						<Play aria-hidden="true" className="size-4" />
					)}
				</Button>
				{label}
			</figcaption>
		</figure>
	);
}
