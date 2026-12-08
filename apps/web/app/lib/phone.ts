/**
 * Display form of an E.164 phone number, as the intro traces it: the country
 * calling code, then the national number in pairs of digits, with a single
 * leading digit when the national number has an odd length
 * (`+33183644580` → `+33 1 83 64 45 80`).
 */

/**
 * Two-digit country calling codes of ITU-T E.164. Codes starting with 1 or 7
 * have one digit; every code that is neither one- nor two-digit has three.
 */
const TWO_DIGIT_CALLING_CODES = new Set([
	'20',
	'27',
	'30',
	'31',
	'32',
	'33',
	'34',
	'36',
	'39',
	'40',
	'41',
	'43',
	'44',
	'45',
	'46',
	'47',
	'48',
	'49',
	'51',
	'52',
	'53',
	'54',
	'55',
	'56',
	'57',
	'58',
	'60',
	'61',
	'62',
	'63',
	'64',
	'65',
	'66',
	'81',
	'82',
	'84',
	'86',
	'90',
	'91',
	'92',
	'93',
	'94',
	'95',
	'98',
]);

const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Number of digits of the country calling code at the start of `digits`. */
export function callingCodeLength(digits: string): 1 | 2 | 3 {
	if (digits.startsWith('1') || digits.startsWith('7')) {
		return 1;
	}
	return TWO_DIGIT_CALLING_CODES.has(digits.slice(0, 2)) ? 2 : 3;
}

/** Groups digits in pairs from the end: `183644580` → `1 83 64 45 80`. */
function pairs(digits: string): string {
	const groups: string[] = [];
	let index = digits.length % 2;
	if (index === 1) {
		groups.push(digits.slice(0, 1));
	}
	for (; index < digits.length; index += 2) {
		groups.push(digits.slice(index, index + 2));
	}
	return groups.join(' ');
}

/** Display form of an E.164 number, or `null` when `phone` is not in E.164 format. */
export function formatPhoneForDisplay(phone: string): string | null {
	const value = phone.trim();
	if (!E164.test(value)) {
		return null;
	}
	const digits = value.slice(1);
	const codeLength = callingCodeLength(digits);
	return `+${digits.slice(0, codeLength)} ${pairs(digits.slice(codeLength))}`;
}

/** Number of decimal digits in `text`. */
export function countDigits(text: string): number {
	let count = 0;
	for (const character of text) {
		if (character >= '0' && character <= '9') {
			count += 1;
		}
	}
	return count;
}
