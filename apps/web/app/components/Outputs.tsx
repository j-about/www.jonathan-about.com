/**
 * Output of each page: what the terminal prints after the command that opened
 * it. Every output starts with the page's only `<h1>`.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type {
	ContactLinkContent,
	EducationContent,
	InterfaceLabels,
	LegalSectionContent,
	ProfileContent,
	ProjectContent,
	SkillGroupContent,
} from '../lib/content.ts';
import { formatMonth } from '../lib/dates.ts';
import { useEditAttributes } from '../lib/editable.tsx';
import { displayAddress, type SafeLink } from '../lib/links.ts';
import { inlineText } from '../lib/markdown.ts';
import { projectPath } from '../lib/routes.ts';
import type { CommandSuggestion } from '../lib/suggestions.ts';
import { AsciiLogo } from './AsciiLogo.tsx';
import { Markdown } from './Markdown.tsx';

/** Word shown in place of the end month of an ongoing education entry. */
const ONGOING = 'present';

/**
 * Heading of an output. Page titles are set in capitals; `verbatim` keeps the
 * text as typed (error messages that repeat the visitor's input).
 */
function Heading({
	children,
	verbatim = false,
}: {
	readonly children: ReactNode;
	readonly verbatim?: boolean;
}): ReactNode {
	return (
		<h1 className={verbatim ? 'verbatim' : undefined} data-block="" data-keep-with-next="">
			{children}
		</h1>
	);
}

function ExternalLink({
	link,
	children,
}: {
	readonly link: SafeLink;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<a href={link.href} rel={link.kind === 'external' ? 'external noopener noreferrer' : undefined}>
			{children}
		</a>
	);
}

export function HomeOutput({ profile }: { readonly profile: ProfileContent }): ReactNode {
	const editAttributes = useEditAttributes();
	return (
		<>
			<h1
				className="name"
				data-block=""
				data-keep-with-next=""
				{...editAttributes({ collection: 'profile', item: profile.id, fields: ['full_name'] })}
			>
				{profile.fullName}
			</h1>
			<p
				data-block=""
				{...editAttributes({ collection: 'profile', item: profile.id, fields: ['job_title'] })}
			>
				{profile.jobTitle}
			</p>
			{profile.expertise.length === 0 ? null : (
				<ul
					className="expertise"
					{...editAttributes({ collection: 'profile', item: profile.id, fields: ['expertise'] })}
				>
					{profile.expertise.map((label) => (
						<li key={label} data-block="">
							{label}
						</li>
					))}
				</ul>
			)}
		</>
	);
}

export function SkillsOutput({
	title,
	groups,
}: {
	readonly title: string;
	readonly groups: readonly SkillGroupContent[];
}): ReactNode {
	const editAttributes = useEditAttributes();
	return (
		<>
			<Heading>{title}</Heading>
			{groups.map((group) => (
				<section key={group.id} aria-labelledby={`skill-group-${group.id}`}>
					<h2
						id={`skill-group-${group.id}`}
						data-block=""
						data-keep-with-next=""
						{...editAttributes({
							collection: 'skill_groups',
							item: group.id,
							fields: ['category', 'matrix_alias', 'skills'],
						})}
					>
						{group.category}
						{group.matrixAlias === '' ? null : <span className="tag"> ({group.matrixAlias})</span>}
					</h2>
					<ul className="columns">
						{group.skills.map((skill) => (
							<li key={skill.id} data-block="">
								{skill.name}
							</li>
						))}
					</ul>
				</section>
			))}
		</>
	);
}

/** First paragraph of a project's description, as plain text. */
export function projectSummary(project: ProjectContent): string {
	const paragraph = project.description.blocks.find((block) => block.type === 'paragraph');
	return paragraph === undefined ? '' : inlineText(paragraph.children);
}

export function ProjectsOutput({
	title,
	projects,
}: {
	readonly title: string;
	readonly projects: readonly ProjectContent[];
}): ReactNode {
	const editAttributes = useEditAttributes();
	return (
		<>
			<Heading>{title}</Heading>
			<ul className="entries">
				{projects.map((project) => {
					const summary = projectSummary(project);
					return (
						<li
							key={project.id}
							data-block=""
							{...editAttributes({
								collection: 'projects',
								item: project.id,
								fields: ['title', 'description'],
							})}
						>
							<Link to={projectPath(project.slug)}>{project.title}</Link>
							{summary === '' ? null : <p>{summary}</p>}
						</li>
					);
				})}
			</ul>
		</>
	);
}

export function ProjectOutput({ project }: { readonly project: ProjectContent }): ReactNode {
	const editAttributes = useEditAttributes();
	const links = [project.website, project.github].filter((link) => link !== null);
	return (
		<>
			<h1
				data-block=""
				data-keep-with-next=""
				{...editAttributes({ collection: 'projects', item: project.id, fields: ['title'] })}
			>
				{project.title}
			</h1>
			{project.asciiLogo === null ? null : (
				<AsciiLogo
					art={project.asciiLogo}
					label={project.title}
					editAttributes={editAttributes({
						collection: 'projects',
						item: project.id,
						fields: ['ascii_logo'],
					})}
				/>
			)}
			<div
				className="markdown"
				{...editAttributes({ collection: 'projects', item: project.id, fields: ['description'] })}
			>
				<Markdown document={project.description} headingLevel={2} />
			</div>
			{links.length === 0 ? null : (
				<ul
					className="links"
					{...editAttributes({
						collection: 'projects',
						item: project.id,
						fields: ['website_url', 'github_url'],
					})}
				>
					{links.map((link) => (
						<li key={link.href} data-block="">
							<ExternalLink link={link}>{displayAddress(link)}</ExternalLink>
						</li>
					))}
				</ul>
			)}
		</>
	);
}

function MonthTime({ month }: { readonly month: string }): ReactNode {
	return <time dateTime={month}>{formatMonth(month)}</time>;
}

export function EducationOutput({
	title,
	entries,
}: {
	readonly title: string;
	readonly entries: readonly EducationContent[];
}): ReactNode {
	const editAttributes = useEditAttributes();
	return (
		<>
			<Heading>{title}</Heading>
			<ul className="entries">
				{entries.map((entry) => (
					<li
						key={entry.id}
						data-block=""
						{...editAttributes({
							collection: 'education',
							item: entry.id,
							fields: ['school', 'degree', 'field_of_study', 'start_month', 'end_month'],
						})}
					>
						<p className="dates">
							<MonthTime month={entry.startMonth} /> –{' '}
							{entry.endMonth === null ? ONGOING : <MonthTime month={entry.endMonth} />}
						</p>
						<p>{entry.fieldOfStudy}</p>
						<p className="detail">
							{entry.degree}, {entry.school}
						</p>
					</li>
				))}
			</ul>
		</>
	);
}

export function ContactOutput({
	title,
	links,
}: {
	readonly title: string;
	readonly links: readonly ContactLinkContent[];
}): ReactNode {
	const editAttributes = useEditAttributes();
	return (
		<>
			<Heading>{title}</Heading>
			<ul className="contact-links">
				{links.map((entry) => (
					<li
						key={entry.id}
						data-block=""
						{...editAttributes({
							collection: 'contact_links',
							item: entry.id,
							fields: ['label', 'url'],
						})}
					>
						<ExternalLink link={entry.link}>{entry.label}</ExternalLink>{' '}
						<span className="address">{displayAddress(entry.link)}</span>
					</li>
				))}
			</ul>
		</>
	);
}

export function LegalOutput({
	title,
	sections,
}: {
	readonly title: string;
	readonly sections: readonly LegalSectionContent[];
}): ReactNode {
	const editAttributes = useEditAttributes();
	return (
		<>
			<Heading>{title}</Heading>
			<ul className="toc">
				{sections.map((section) => (
					<li key={section.id} data-block="">
						<a href={`#${section.slug}`}>{section.title}</a>
					</li>
				))}
			</ul>
			{sections.map((section) => (
				<section
					key={section.id}
					id={section.slug}
					aria-labelledby={`${section.slug}-title`}
					{...editAttributes({
						collection: 'legal_sections',
						item: section.id,
						fields: ['title', 'body'],
					})}
				>
					<h2 id={`${section.slug}-title`} data-block="" data-keep-with-next="">
						{section.title}
					</h2>
					<div className="markdown">
						<Markdown document={section.body} headingLevel={3} />
					</div>
				</section>
			))}
		</>
	);
}

export function NotFoundOutput({
	command,
	labels,
	suggestions,
}: {
	readonly command: string;
	readonly labels: InterfaceLabels;
	readonly suggestions: readonly CommandSuggestion[];
}): ReactNode {
	return (
		<>
			<Heading verbatim>
				{command === '' ? labels.notFound : `${command}: ${labels.notFound}`}
			</Heading>
			{suggestions.length === 0 ? null : (
				<>
					<p data-block="" data-keep-with-next="">
						{labels.suggestions}
					</p>
					<ul className="suggestions">
						{suggestions.map((suggestion) => (
							<li key={suggestion.path} data-block="">
								<Link to={suggestion.path}>{suggestion.command}</Link>
							</li>
						))}
					</ul>
				</>
			)}
		</>
	);
}

/**
 * Shown when content cannot be read from Directus and none is cached. The
 * text is part of the application, as no content is available.
 */
export function UnavailableOutput(): ReactNode {
	return (
		<>
			<Heading verbatim>503: service unavailable</Heading>
			<p data-block="">The content of this website cannot be loaded right now.</p>
			<p data-block="">Please try again in a minute.</p>
		</>
	);
}

/** Shown for unexpected server errors. */
export function ErrorOutput(): ReactNode {
	return (
		<>
			<Heading verbatim>500: internal error</Heading>
			<p data-block="">Something went wrong while rendering this page.</p>
			<p data-block="">Please try again in a minute.</p>
		</>
	);
}
