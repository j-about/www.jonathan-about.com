/**
 * The optional command line at the bottom of the terminal: a text field after
 * the prompt, with completion (Tab), history (Up and Down) and the commands of
 * `app/lib/commands.ts`, then a button labelled `ui_help` that runs `help`,
 * whose output makes every command a link or a button. Completion candidates
 * are shown as buttons above the field and announced to screen readers;
 * choosing one completes the field and hands focus back to it
 * (`app/lib/focus.ts`).
 */

import { type FormEvent, type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';
import { type CommandContext, completeCommand } from '../lib/commands.ts';
import { handFocus } from '../lib/focus.ts';
import { BracketLabel } from './Menu.tsx';
import { PROMPT_DIRECTORY, PROMPT_HOST } from './Prompt.tsx';

export function CommandLine({
	placeholder,
	helpLabel,
	context,
	history,
	onRun,
}: {
	readonly placeholder: string;
	/** Label of the button that runs `help`. */
	readonly helpLabel: string;
	readonly context: CommandContext;
	/** Commands run so far, oldest first. */
	readonly history: readonly string[];
	readonly onRun: (command: string) => void;
}): ReactNode {
	const [value, setValue] = useState('');
	const [candidates, setCandidates] = useState<readonly string[]>([]);
	/** Position in `history` while browsing it, `history.length` when not. */
	const [cursor, setCursor] = useState<number | null>(null);
	const [draft, setDraft] = useState('');
	const inputRef = useRef<HTMLInputElement>(null);
	const completionsId = useId();
	const label = placeholder === '' ? 'Command' : placeholder;

	const submit = (event: FormEvent<HTMLFormElement>): void => {
		event.preventDefault();
		const command = value;
		setValue('');
		setCandidates([]);
		setCursor(null);
		setDraft('');
		onRun(command);
	};

	const browse = (step: -1 | 1): void => {
		if (history.length === 0) {
			return;
		}
		const current = cursor ?? history.length;
		const next = Math.min(Math.max(0, current + step), history.length);
		if (cursor === null) {
			setDraft(value);
		}
		setCursor(next === history.length ? null : next);
		setValue(next === history.length ? draft : (history[next] ?? ''));
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
		if (event.altKey || event.ctrlKey || event.metaKey) {
			return;
		}
		if (event.key === 'Tab' && !event.shiftKey && value.trim() !== '') {
			const completion = completeCommand(value, context);
			if (completion !== null && (completion.value !== value || completion.candidates.length > 0)) {
				event.preventDefault();
				setValue(completion.value);
				setCandidates(completion.candidates);
			}
			return;
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			browse(-1);
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			browse(1);
		} else if (event.key === 'Escape' && (value !== '' || candidates.length > 0)) {
			event.preventDefault();
			setValue('');
			setCandidates([]);
		}
	};

	return (
		<form className="command-line" onSubmit={submit}>
			<div className="completions" id={completionsId} aria-live="polite">
				{candidates.length === 0 ? null : (
					<ul>
						{candidates.map((candidate) => (
							<li key={candidate}>
								<button
									type="button"
									className="button completion"
									onClick={() => {
										handFocus(inputRef.current);
										setValue(`${candidate} `);
										setCandidates([]);
									}}
								>
									{candidate}
								</button>
							</li>
						))}
					</ul>
				)}
			</div>
			<div className="command-row">
				<span className="prompt-path" aria-hidden="true">
					<span className="prompt-host">{PROMPT_HOST}</span>
					{PROMPT_DIRECTORY}
				</span>
				<span className="command-field" data-placeholder={placeholder}>
					<input
						ref={inputRef}
						type="text"
						className="command-input"
						name="command"
						value={value}
						placeholder={placeholder}
						aria-label={label}
						aria-describedby={completionsId}
						autoComplete="off"
						autoCapitalize="none"
						autoCorrect="off"
						spellCheck={false}
						enterKeyHint="go"
						data-command-input=""
						onChange={(event) => {
							setValue(event.target.value);
							setCandidates([]);
							setCursor(null);
						}}
						onKeyDown={onKeyDown}
					/>
				</span>
				<button
					type="button"
					className="button help-button"
					data-action="help"
					onClick={() => onRun('help')}
				>
					<BracketLabel>{helpLabel}</BracketLabel>
				</button>
			</div>
		</form>
	);
}
