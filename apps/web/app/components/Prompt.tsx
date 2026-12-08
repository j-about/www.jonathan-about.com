/**
 * The prompt of the terminal and the line that shows it with a command.
 */

import type { ReactNode } from 'react';

/** User and host part of the prompt. */
export const PROMPT_HOST = 'jonathan@about:';

/** Working directory part of the prompt. */
export const PROMPT_DIRECTORY = '~$';

/** Prompt of the terminal: user, host and working directory. */
export const PROMPT = `${PROMPT_HOST}${PROMPT_DIRECTORY}`;

/** Prompt line: the prompt, then the command that printed what follows it. */
export function PromptLine({
	command,
	block = 'prompt',
	keepWithNext = false,
}: {
	readonly command: string;
	/** Value of `data-block`. */
	readonly block?: string;
	/** Whether the line starts the same screen as the block after it. */
	readonly keepWithNext?: boolean;
}): ReactNode {
	return (
		<p className="prompt" data-block={block} data-keep-with-next={keepWithNext ? '' : undefined}>
			<span className="prompt-path">{PROMPT}</span>
			{command === '' ? null : <span className="prompt-command"> {command}</span>}
		</p>
	);
}
