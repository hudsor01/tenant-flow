import { SampleRentRoll } from "#components/rent-roll/sample-rent-roll-view";
import { ownerPageMetadata } from "#lib/seo/owner-page-metadata";

export const metadata = ownerPageMetadata(
	"Sample Rent Roll",
	"A made-up portfolio that shows what a rent roll looks like.",
);

export default function SampleRentRollPage() {
	return <SampleRentRoll />;
}
