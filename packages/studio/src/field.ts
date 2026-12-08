/**
 * Reading of the `fieldData` prop the Studio form passes to every interface:
 * the field as the form shows it. The value comes from the Studio, outside
 * the types of the extension, so it is checked before use.
 */

/** Name of the field as the form label shows it, in the Studio language, if the form gave one. */
export function fieldLabelOf(fieldData: unknown): string | null {
	if (typeof fieldData !== 'object' || fieldData === null || !('name' in fieldData)) {
		return null;
	}
	const { name } = fieldData;
	return typeof name === 'string' && name.trim() !== '' ? name : null;
}
