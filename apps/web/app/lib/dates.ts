/**
 * Months of the education entries (`YYYY-MM`), shown as `Oct 2024`.
 */

const MONTH_NAMES = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec',
] as const;

/** `2024-10` → `Oct 2024`; any other value is returned as is. */
export function formatMonth(month: string): string {
	const match = /^([0-9]{4})-(0[1-9]|1[0-2])$/.exec(month);
	if (match === null) {
		return month;
	}
	const [, year = '', monthNumber = ''] = match;
	const name = MONTH_NAMES[Number(monthNumber) - 1];
	return name === undefined ? month : `${name} ${year}`;
}
