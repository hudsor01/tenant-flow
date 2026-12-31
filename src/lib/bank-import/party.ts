/** Who the other side of a bank row was, from what the bank wrote. */

import { wordsOf } from "./review-row";

/** The parts of a description that name someone: no numbers, no `jargon`. */
export const partyParts = (
	description: string,
	jargon: ReadonlySet<string>,
	between: RegExp = /\s+/,
) =>
	description.split(between).filter((part) => {
		const words = wordsOf(part);
		return (
			!/\d/.test(part) &&
			words.length > 0 &&
			!words.every((word) => jargon.has(word) || word.startsWith("autop"))
		);
	});

/** Shorter ones are more often initials. */
const isLong = (part: string) => part.length > 3;

/** The parts as a name to show: "SMITH-JONES" is "Smith-Jones", "ABC" stays. */
export const partyName = (
	parts: readonly string[],
	isWord: (part: string) => boolean = isLong,
) =>
	parts
		.map((part) =>
			isWord(part) && part === part.toUpperCase()
				? part
						.toLowerCase()
						.replace(/(^|-)\p{L}/gu, (start) => start.toUpperCase())
				: part,
		)
		.join(" ")
		.slice(0, 100)
		.trim();

/** The parts as the same party's next row would give them. */
export const partyKey = (parts: readonly string[]) =>
	wordsOf(parts.join(" ")).join(" ");
