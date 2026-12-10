// @vitest-environment happy-dom

import { ASCII_ART_LINE_HEIGHT, TAB_SIZE } from '@jonathan-about/shared/terminal';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { AsciiLogo } from '../app/components/AsciiLogo.tsx';
import {
	ContactOutput,
	EducationOutput,
	HomeOutput,
	LegalOutput,
	NotFoundOutput,
	ProjectOutput,
	ProjectsOutput,
	SkillsOutput,
	UnavailableOutput,
} from '../app/components/Outputs.tsx';
import {
	PROMPT,
	type TerminalChrome,
	TerminalFrame,
	TerminalPage,
} from '../app/components/Terminal.tsx';
import { EditableProvider } from '../app/lib/editable.tsx';
import { STATIC_LABELS } from '../app/lib/static-labels.ts';
import {
	CONTACT_LINKS,
	EDUCATION,
	LABELS,
	LAYOUT,
	LEGAL_SECTIONS,
	PAGES,
	PROJECTS,
	SKILL_GROUPS,
} from './fixtures.ts';

afterEach(() => {
	cleanup();
});

function renderAt(path: string, children: ReactNode, preview = false): HTMLElement {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<EditableProvider enabled={preview}>{children}</EditableProvider>
		</MemoryRouter>,
	).container;
}

function renderTerminal(
	path: string,
	chrome: TerminalChrome | null,
	command: string,
	children: ReactNode,
): HTMLElement {
	return renderAt(
		path,
		<TerminalFrame chrome={chrome} commands={null}>
			<TerminalPage command={command}>{children}</TerminalPage>
		</TerminalFrame>,
	);
}

/** Types `command` in the command line and runs it. */
function typeCommand(command: string): void {
	const field = screen.getByRole('textbox', { name: LABELS.commandPlaceholder });
	fireEvent.change(field, { target: { value: command } });
	const form = field.closest('form');
	if (form === null) {
		throw new Error('the command line has no form');
	}
	fireEvent.submit(form);
}

function firstProject() {
	const project = PROJECTS[0];
	if (project === undefined) {
		throw new Error('fixtures changed');
	}
	return project;
}

describe('TerminalFrame', () => {
	it('renders the skip link, the prompt, the output, the menu, the command line and the status bar', () => {
		const container = renderTerminal(
			'/skills',
			{ labels: LABELS, pages: PAGES, tracking: null },
			'cd skills',
			<p data-block="">output</p>,
		);
		expect(screen.getByRole('link', { name: 'Skip to content' }).getAttribute('href')).toBe(
			'#content',
		);
		expect(screen.getByRole('main').id).toBe('content');
		expect(container.querySelector('.prompt')?.textContent).toBe(`${PROMPT} cd skills`);
		const menu = screen.getByRole('navigation');
		expect(
			within(menu)
				.getAllByRole('link')
				.map((link) => link.textContent),
		).toEqual(['[ whoami ]', '[ skills ]', '[ projects ]', '[ education ]', '[ contact ]']);
		expect(within(menu).getByRole('link', { current: 'page' }).getAttribute('href')).toBe(
			'/skills',
		);
		const consoleArea = screen.getByRole('contentinfo');
		expect(within(consoleArea).getByRole('link').getAttribute('href')).toBe('/legal');
		expect(
			within(consoleArea).getByRole('textbox', { name: LABELS.commandPlaceholder }),
		).toBeDefined();
		const help = within(consoleArea).getByRole('button', { name: LABELS.help });
		expect(help.getAttribute('aria-disabled')).toBeNull();
		const statusBar = container.querySelector<HTMLElement>('.status-bar');
		expect(statusBar).not.toBeNull();
		for (const button of within(statusBar ?? consoleArea).getAllByRole('button')) {
			expect(button.getAttribute('aria-disabled')).toBe('true');
		}
		expect(within(consoleArea).queryByText(LABELS.cookieSettings)).toBeNull();
	});

	it('ends the output with an empty log before the first command', () => {
		renderTerminal(
			'/skills',
			{ labels: LABELS, pages: PAGES, tracking: null },
			'cd skills',
			<p data-block="">output</p>,
		);
		const log = screen.getByRole('log');
		expect(log.childElementCount).toBe(0);
		expect(log.closest('[data-output]')?.lastElementChild).toBe(log);
	});

	it('runs help from its button, labelled ui_help, and makes every command of help a link or a button', () => {
		renderTerminal(
			'/skills',
			{ labels: LABELS, pages: PAGES, tracking: null },
			'cd skills',
			<p data-block="">output</p>,
		);
		const help = within(screen.getByRole('contentinfo')).getByRole('button', { name: LABELS.help });
		expect(help.textContent).toBe(`[ ${LABELS.help} ]`);
		fireEvent.click(help);
		const log = screen.getByRole('log');
		expect(log.querySelector('.prompt')?.textContent).toBe(`${PROMPT} help`);
		const commands = [...log.querySelectorAll('.help-command > *')];
		expect(commands.map((control) => [control.tagName, control.textContent])).toEqual([
			['BUTTON', 'help'],
			['BUTTON', 'ls'],
			['A', 'cd'],
			['BUTTON', 'cat'],
			['A', 'whoami'],
			['A', 'contact'],
			['A', 'legal'],
			['BUTTON', 'clear'],
			['BUTTON', 'replay'],
			['BUTTON', 'sound'],
		]);
		fireEvent.click(within(log).getByRole('button', { name: 'ls' }));
		expect(within(log).getByRole('link', { name: 'education' }).getAttribute('href')).toBe(
			'/education',
		);
		fireEvent.click(within(log).getByRole('button', { name: 'clear' }));
		expect(log.childElementCount).toBe(0);
		expect(screen.queryByText('output')).toBeNull();
	});

	it('hands focus to the main area when a button of the log clears the output', () => {
		renderTerminal(
			'/skills',
			{ labels: LABELS, pages: PAGES, tracking: null },
			'cd skills',
			<p data-block="">output</p>,
		);
		typeCommand('cler');
		const log = screen.getByRole('log');
		const clear = within(log).getByRole('button', { name: 'clear' });
		clear.focus();
		fireEvent.click(clear);
		expect(log.childElementCount).toBe(0);
		expect(screen.queryByText('output')).toBeNull();
		expect(document.activeElement).toBe(screen.getByRole('main'));
	});

	it('hands focus to the main area when a button of the log opens the page shown', () => {
		const pages = PAGES.map((entry) =>
			entry.route === '/legal' ? { ...entry, command: '' } : entry,
		);
		renderTerminal('/legal', { labels: LABELS, pages, tracking: null }, 'legal', <p>output</p>);
		typeCommand('lega');
		const log = screen.getByRole('log');
		const legal = within(log).getByRole('button', { name: 'legal' });
		legal.focus();
		fireEvent.click(legal);
		expect(log.childElementCount).toBe(0);
		expect(document.activeElement).toBe(screen.getByRole('main'));
	});

	it('shows the cookie settings button when tracking is configured', () => {
		renderTerminal(
			'/',
			{
				labels: LABELS,
				pages: PAGES,
				tracking: { gtmContainerId: 'GTM-ABCD', cookiebotId: 'id' },
			},
			'whoami',
			<p>output</p>,
		);
		expect(screen.getByRole('button', { name: LABELS.cookieSettings })).toBeDefined();
	});

	it('renders without content when Directus is unavailable', () => {
		renderTerminal('/', null, '', <UnavailableOutput />);
		expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('503: service unavailable');
		expect(screen.queryByRole('navigation')).toBeNull();
		expect(screen.queryByRole('log')).toBeNull();
		expect(screen.queryByRole('textbox')).toBeNull();
		expect(screen.getByRole('link', { name: STATIC_LABELS.skipLink })).toBeDefined();
	});

	it('keeps the status bar, with its fixed labels, on a page without content', () => {
		renderTerminal('/', null, '', <UnavailableOutput />);
		const consoleArea = screen.getByRole('contentinfo');
		expect(
			within(consoleArea)
				.getAllByRole('button')
				.map((button) => button.textContent),
		).toEqual([
			`[ ${STATIC_LABELS.previous} ]`,
			`[ ${STATIC_LABELS.next} ]`,
			`[ ${STATIC_LABELS.sound} ]`,
			`[ ${STATIC_LABELS.replay} ]`,
		]);
		expect(
			within(consoleArea).getByRole('link', { name: STATIC_LABELS.legal }).getAttribute('href'),
		).toBe('/legal');
	});
});

describe('page outputs', () => {
	it('home: name, title and expertise', () => {
		renderAt('/', <HomeOutput profile={LAYOUT.profile} />);
		expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Jane Doe');
		expect(screen.getByText('Software Engineer')).toBeDefined();
		expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
			'Data Engineering',
			'Web Development',
		]);
	});

	it('skills: category first, Matrix alias as a secondary tag', () => {
		renderAt('/skills', <SkillsOutput title="skills" groups={SKILL_GROUPS} />);
		const headings = screen.getAllByRole('heading', { level: 2 });
		expect(headings.map((heading) => heading.textContent)).toEqual(['Languages (Lingua)', 'Tools']);
		expect(headings[0]?.querySelector('.tag')?.textContent).toBe(' (Lingua)');
		const languages = screen.getByRole('region', { name: 'Languages (Lingua)' });
		expect(
			within(languages)
				.getAllByRole('listitem')
				.map((item) => item.textContent),
		).toEqual(['TypeScript', 'Python']);
	});

	it('projects: one link per project with its summary', () => {
		renderAt('/projects', <ProjectsOutput title="projects" projects={PROJECTS} />);
		expect(screen.getByRole('link', { name: 'Alpha' }).getAttribute('href')).toBe(
			'/projects/alpha',
		);
		expect(screen.getByText('First project.')).toBeDefined();
		expect(screen.getByRole('link', { name: 'Beta' }).getAttribute('href')).toBe(
			'/projects/beta-tool',
		);
	});

	it('project: ASCII logo hidden from assistive technologies, named after the project', () => {
		const container = renderAt('/projects/alpha', <ProjectOutput project={firstProject()} />);
		const logo = screen.getByRole('img', { name: 'Alpha' });
		const art = logo.querySelector('pre');
		expect(logo.getAttribute('tabindex'), 'the box in the Tab order, for when it scrolls').toBe(
			'0',
		);
		expect(art?.getAttribute('aria-hidden')).toBe('true');
		expect(art?.hasAttribute('tabindex'), 'never the art').toBe(false);
		expect(art?.textContent).toBe(' /\\\n/--\\');
		expect(art?.getAttribute('style')).toContain('--ascii-columns: 4');
		expect(screen.getByRole('link', { name: 'alpha.example.com' }).getAttribute('rel')).toBe(
			'external noopener noreferrer',
		);
		expect(screen.getByRole('link', { name: 'github.com/jane/alpha' })).toBeDefined();
		expect(container.querySelector('strong')?.textContent).toBe('Alpha');
	});

	it('ASCII logo: tabs reach the next tab stop, in the measure as on screen', () => {
		render(<AsciiLogo art={'\t\t\t\tABCDEFGHIJ\nshort'} label="Tabbed" />);
		const art = screen.getByRole('img', { name: 'Tabbed' }).querySelector('pre');
		expect(art?.style.getPropertyValue('--ascii-columns')).toBe('42');
		expect(art?.style.tabSize).toBe(String(TAB_SIZE));
		expect(art?.style.getPropertyValue('--ascii-line-height')).toBe(String(ASCII_ART_LINE_HEIGHT));
	});

	it('ASCII logo: drawn without whitespace at line ends and blank lines around it', () => {
		render(<AsciiLogo art={'\r\n  \n ab  \r\n\tc\t\n\n \n'} label="Trimmed" />);
		const art = screen.getByRole('img', { name: 'Trimmed' }).querySelector('pre');
		expect(art?.textContent).toBe(' ab\n\tc');
		expect(art?.style.getPropertyValue('--ascii-columns')).toBe('9');
		expect(art?.style.getPropertyValue('--ascii-rows')).toBe('2');
	});

	it('ASCII logo: nothing for a blank drawing', () => {
		const { container } = render(<AsciiLogo art={' \n\t\n'} label="Blank" />);
		expect(container.innerHTML).toBe('');
	});

	it('education: dates, field, degree and school, ongoing entries end with ui_ongoing', () => {
		renderAt(
			'/education',
			<EducationOutput title="education" entries={EDUCATION} ongoing={LABELS.ongoing} />,
		);
		const items = screen.getAllByRole('listitem');
		expect(items[0]?.textContent).toBe(
			`Oct 2024 – ${LABELS.ongoing}Machine LearningCertificate, Night School`,
		);
		expect(items[1]?.querySelector('time')?.getAttribute('dateTime')).toBe('2015-09');
	});

	it('contact: each link with its address', () => {
		renderAt('/contact', <ContactOutput title="contact" links={CONTACT_LINKS} />);
		expect(screen.getByRole('link', { name: 'Email' }).getAttribute('href')).toBe(
			'mailto:jane@example.com',
		);
		expect(screen.getByRole('link', { name: 'Email' }).getAttribute('rel')).toBeNull();
		expect(screen.getByText('jane@example.com')).toBeDefined();
		expect(screen.getByText('+33123456789')).toBeDefined();
	});

	it('legal: a table of contents and three anchored sections', () => {
		renderAt('/legal', <LegalOutput title="legal" sections={LEGAL_SECTIONS} />);
		const sections = screen.getAllByRole('region');
		expect(sections.map((section) => section.id)).toEqual([
			'legal-notice',
			'privacy-policy',
			'terms-of-use',
		]);
		expect(screen.getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe(
			'#privacy-policy',
		);
		expect(screen.getByRole('heading', { level: 3, name: 'Owner' })).toBeDefined();
		expect(screen.getByRole('link', { name: 'legal notice' }).getAttribute('href')).toBe(
			'#legal-notice',
		);
	});

	it('not found: the typed command and suggestions', () => {
		renderAt(
			'/skils',
			<NotFoundOutput
				command="skils"
				labels={LABELS}
				suggestions={[{ command: 'cd skills', path: '/skills' }]}
			/>,
		);
		expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('skils: command not found');
		expect(screen.getByText('Did you mean:')).toBeDefined();
		expect(screen.getByRole('link', { name: 'cd skills' }).getAttribute('href')).toBe('/skills');
	});
});

describe('blocks', () => {
	it('marks every block, headings kept with the next block, and never nests blocks', () => {
		const container = renderAt(
			'/legal',
			<>
				<LegalOutput title="legal" sections={LEGAL_SECTIONS} />
				<ProjectOutput project={firstProject()} />
			</>,
		);
		const blocks = [...container.querySelectorAll('[data-block]')];
		expect(blocks.length).toBeGreaterThan(10);
		for (const block of blocks) {
			expect(block.parentElement?.closest('[data-block]')).toBeNull();
		}
		for (const heading of container.querySelectorAll('h1, h2, h3, h4')) {
			expect(heading.hasAttribute('data-keep-with-next')).toBe(true);
		}
	});
});

describe('visual editing attributes', () => {
	it('are rendered in preview mode only', () => {
		const publicPage = renderAt('/', <HomeOutput profile={LAYOUT.profile} />);
		expect(publicPage.querySelector('[data-directus]')).toBeNull();
		cleanup();

		const preview = renderAt('/', <HomeOutput profile={LAYOUT.profile} />, true);
		expect(preview.querySelector('h1')?.getAttribute('data-directus')).toBe(
			'collection:profile;item:1;fields:full_name;mode:popover',
		);
	});
});
