/**
 * Page change animation of the terminal: the command on the prompt line types
 * itself, then the output prints, line by line from the top.
 *
 * The animation is visual only: the new page is already in the DOM, and the
 * animation reveals it with a clip path, so assistive technologies read the
 * page at once. It lasts at most `TYPING_MS + PRINTING_MS` (400 ms), any
 * click or key press completes it at once, and it does not run when the
 * visitor asks for reduced motion.
 */

/** Longest typing of the command, in milliseconds. */
export const TYPING_MS = 200;

/** Time per typed character, in milliseconds. */
export const CHARACTER_MS = 20;

/** Printing of the output, in milliseconds. */
export const PRINTING_MS = 180;

/** Number of steps of the printing (lines revealed at once). */
const PRINTING_STEPS = 12;

export interface PageChangeAnimation {
	/** Completes the animation at once. */
	finish(): void;
	/** Resolves when the animation has finished or was completed. */
	readonly finished: Promise<void>;
}

/** Duration of the typing of `characters` characters, in milliseconds. */
export function typingDuration(characters: number): number {
	return Math.min(TYPING_MS, Math.max(0, characters) * CHARACTER_MS);
}

/**
 * Plays the page change on `command` (the typed command) and `output`, and
 * calls `onType` for each typed character (for the typing sound). Returns
 * `null` when there is nothing to animate.
 */
export function playPageChange(options: {
	readonly command: HTMLElement | null;
	readonly output: HTMLElement;
	readonly onType?: () => void;
}): PageChangeAnimation | null {
	const { command, output, onType } = options;
	if (typeof output.animate !== 'function') {
		return null;
	}
	const characters = command === null ? 0 : Array.from(command.textContent ?? '').length;
	const typing = typingDuration(characters);
	const animations: Animation[] = [];
	const timers: number[] = [];
	if (command !== null && typing > 0) {
		animations.push(
			command.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
				duration: typing,
				easing: `steps(${characters}, end)`,
				fill: 'backwards',
			}),
		);
		if (onType !== undefined) {
			const interval = typing / characters;
			for (let index = 0; index < characters; index += 1) {
				timers.push(window.setTimeout(onType, index * interval));
			}
		}
	}
	animations.push(
		output.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
			delay: typing,
			duration: PRINTING_MS,
			easing: `steps(${PRINTING_STEPS}, end)`,
			fill: 'backwards',
		}),
	);

	const finish = (): void => {
		for (const timer of timers) {
			window.clearTimeout(timer);
		}
		timers.length = 0;
		for (const animation of animations) {
			if (animation.playState !== 'finished') {
				animation.finish();
			}
		}
	};
	const finished = Promise.all(
		animations.map((animation) =>
			animation.finished.then(
				() => undefined,
				() => undefined,
			),
		),
	).then(() => undefined);
	return { finish, finished };
}

/**
 * Completes `animation` on the next click, tap or key press, and stops
 * listening once it has finished.
 */
export function finishOnInteraction(animation: PageChangeAnimation): void {
	const finish = (): void => {
		animation.finish();
	};
	const options = { capture: true, once: true } as const;
	document.addEventListener('pointerdown', finish, options);
	document.addEventListener('keydown', finish, options);
	void animation.finished.then(() => {
		document.removeEventListener('pointerdown', finish, options);
		document.removeEventListener('keydown', finish, options);
	});
}
