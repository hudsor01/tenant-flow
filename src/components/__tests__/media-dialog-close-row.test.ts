/**
 * A dialog that shows media edge to edge (`p-2`) gives the close button its
 * own row, the visible title's: with the title hidden, the X sat on the PDF
 * viewer's toolbar and on photos (LEFT-06). Under 768px the button is 44px
 * (globals.css), so the row is taller and its text ends sooner.
 */
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Each edge-to-edge dialog that has the built-in close button. */
const dialogs = globSync("src/**/*.tsx")
	.filter((file) => !file.includes(".test."))
	.flatMap((file) =>
		(
			readFileSync(join(process.cwd(), file), "utf8").match(
				/<DialogContent[\s\S]*?<\/DialogContent>/g,
			) ?? []
		)
			.filter((source) => {
				const props = source.slice(0, source.indexOf("DialogTitle"));
				return (
					/className="[^"]*\bp-[0-2]\b/.test(props) &&
					!props.includes("showCloseButton={false}")
				);
			})
			.map((source): [string, string] => [file, source]),
	);

describe("media dialogs", () => {
	it("finds the document and photo previews", () => {
		expect(dialogs.map(([file]) => file)).toEqual(
			expect.arrayContaining([
				"src/components/documents/document-row.tsx",
				"src/components/maintenance/detail/photos-card.tsx",
			]),
		);
	});

	it.each(dialogs)(
		"%s shows its title beside the close button",
		(_, source) => {
			const title = /<DialogTitle className="([^"]*)"/.exec(source)?.[1];
			expect(title?.split(" ")).toEqual(
				expect.arrayContaining(["pr-10", "max-md:py-5", "max-md:pr-14"]),
			);
			expect(title).not.toMatch(/\bsr-only\b/);
		},
	);
});
