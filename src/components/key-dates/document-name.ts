import type { DocumentRow } from "#hooks/api/query-keys/document-keys";

/** A vault file's title, or its file name without the upload timestamp. */
export function documentName(
	file: Pick<DocumentRow, "title" | "file_path">,
): string {
	const fileName = file.file_path.split("/").pop() ?? file.file_path;
	return file.title || fileName.replace(/^\d{10,}-/, "");
}
