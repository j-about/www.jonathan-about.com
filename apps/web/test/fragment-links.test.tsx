// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react';
import { type ReactNode, useRef } from 'react';
import { BrowserRouter, useLocation, useNavigationType } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import {
	fragmentNavigation,
	fragmentTarget,
	type LinkBase,
	useFragmentLinks,
} from '../app/lib/fragment-links.ts';

afterEach(() => {
	cleanup();
	document.body.replaceChildren();
});

/** A page with a skip link and an output: contents, two sections and links elsewhere. */
function legalOutput(): HTMLElement {
	const page = document.createElement('div');
	page.innerHTML = `
		<a class="skip" href="#content">skip</a>
		<main id="content">
			<div data-output="">
				<ul class="toc">
					<li data-block=""><a href="#privacy-policy">Privacy policy</a></li>
					<li data-block=""><a href="#terms-of-use"><span>Terms of use</span></a></li>
					<li data-block=""><a href="#missing">Missing</a></li>
					<li data-block=""><a href="/contact#links">Contact</a></li>
				</ul>
				<section id="privacy-policy"><h2 data-block="">Privacy policy</h2></section>
				<section id="terms-of-use"><h2 data-block="">Terms of use</h2></section>
			</div>
		</main>`;
	document.body.append(page);
	return page;
}

function link(page: HTMLElement, selector: string): HTMLAnchorElement {
	const element = page.querySelector(selector);
	if (!(element instanceof HTMLAnchorElement)) {
		throw new Error(`no link ${selector}`);
	}
	return element;
}

/** The navigation a click on `element` asks for, with `init`, at the address `base`. */
function clickOn(
	element: Element,
	init: MouseEventInit = {},
	base: LinkBase = window.location,
): ReturnType<typeof fragmentNavigation> {
	let navigation: ReturnType<typeof fragmentNavigation> = null;
	const listener = (event: MouseEvent): void => {
		navigation = fragmentNavigation(event, base);
		event.preventDefault();
	};
	document.addEventListener('click', listener);
	element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
	document.removeEventListener('click', listener);
	return navigation;
}

describe('fragmentTarget', () => {
	it('finds the element of the output that the fragment names, decoded', () => {
		const page = legalOutput();
		const output = page.querySelector('[data-output]');
		if (output === null) {
			throw new Error('no output');
		}
		expect(fragmentTarget(output, '#terms-of-use')?.id).toBe('terms-of-use');
		expect(fragmentTarget(output, '#terms%2Dof%2Duse')?.id).toBe('terms-of-use');
		expect(fragmentTarget(output, '#content'), 'outside the output').toBeNull();
		expect(fragmentTarget(output, '#missing')).toBeNull();
		expect(fragmentTarget(output, '#')).toBeNull();
		expect(fragmentTarget(output, '')).toBeNull();
		expect(fragmentTarget(output, '#%E0%A4%A')).toBeNull();
	});
});

describe('fragmentNavigation', () => {
	it('follows a link of the output to a fragment of it, keeping the address', () => {
		const page = legalOutput();
		window.history.replaceState(null, '', '/legal?page=2');
		expect(clickOn(link(page, 'a[href="#privacy-policy"]'))).toEqual({
			to: { pathname: '/legal', search: '?page=2', hash: '#privacy-policy' },
			replace: false,
		});
		const base: LinkBase = {
			href: 'https://www.example.test/legal',
			origin: 'https://www.example.test',
			pathname: '/legal',
			search: '',
		};
		expect(clickOn(link(page, 'a[href="#privacy-policy"]'), {}, base), 'another origin').toBeNull();
	});

	it('replaces the current entry when the link names the address shown', () => {
		const page = legalOutput();
		window.history.replaceState(null, '', '/legal#terms-of-use');
		const label = page.querySelector('a[href="#terms-of-use"] span');
		if (label === null) {
			throw new Error('no label');
		}
		expect(clickOn(label), 'a click on the text of the link').toEqual({
			to: { pathname: '/legal', search: '', hash: '#terms-of-use' },
			replace: true,
		});
	});

	it('leaves a link opened elsewhere, a download and a handled click to the browser', () => {
		const page = legalOutput();
		window.history.replaceState(null, '', '/legal');
		const privacy = link(page, 'a[href="#privacy-policy"]');
		for (const init of [
			{ button: 1 },
			{ ctrlKey: true },
			{ metaKey: true },
			{ shiftKey: true },
			{ altKey: true },
		]) {
			expect(clickOn(privacy, init), JSON.stringify(init)).toBeNull();
		}
		privacy.target = '_blank';
		expect(clickOn(privacy), 'target').toBeNull();
		privacy.target = '_self';
		expect(clickOn(privacy), 'target _self').not.toBeNull();
		privacy.removeAttribute('target');
		privacy.setAttribute('download', '');
		expect(clickOn(privacy), 'download').toBeNull();
		privacy.removeAttribute('download');

		let navigation: ReturnType<typeof fragmentNavigation> = null;
		privacy.addEventListener('click', (event) => {
			event.preventDefault();
		});
		document.addEventListener(
			'click',
			(event) => {
				navigation = fragmentNavigation(event, window.location);
			},
			{ once: true },
		);
		privacy.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
		expect(navigation, 'a click already handled').toBeNull();
	});

	it('leaves links to another address, to nothing in the output and out of it to the browser', () => {
		const page = legalOutput();
		window.history.replaceState(null, '', '/legal');
		expect(clickOn(link(page, 'a[href="#missing"]'))).toBeNull();
		expect(clickOn(link(page, 'a[href="/contact#links"]'))).toBeNull();
		expect(clickOn(link(page, 'a.skip')), 'the skip link').toBeNull();
		window.history.replaceState(null, '', '/legal?page=2');
		const other = link(page, 'a[href="#privacy-policy"]');
		other.setAttribute('href', '/legal#privacy-policy');
		expect(clickOn(other), 'another search').toBeNull();
		const heading = page.querySelector('section h2');
		if (heading === null) {
			throw new Error('no heading');
		}
		expect(clickOn(heading), 'not a link').toBeNull();
	});
});

function Probe(): ReactNode {
	const location = useLocation();
	const type = useNavigationType();
	return (
		<p data-testid="location">{`${type} ${location.key} ${location.pathname}${location.search}${location.hash}`}</p>
	);
}

function Terminal(): ReactNode {
	const terminalRef = useRef<HTMLDivElement>(null);
	useFragmentLinks(terminalRef);
	return (
		<div ref={terminalRef}>
			<div data-output="">
				<a href="#privacy-policy">Privacy policy</a>
				<a href="#terms-of-use">Terms of use</a>
				<section id="privacy-policy">Privacy</section>
				<section id="terms-of-use">Terms</section>
			</div>
			<Probe />
		</div>
	);
}

function shown(): string[] {
	return (screen.getByTestId('location').textContent ?? '').split(' ');
}

describe('useFragmentLinks', () => {
	it('gives every link to a fragment its own location, also the one the address names', () => {
		window.history.replaceState({ key: 'first', idx: 0 }, '', '/legal');
		const length = window.history.length;
		render(
			<BrowserRouter>
				<Terminal />
			</BrowserRouter>,
		);
		expect(shown()).toEqual(['POP', 'first', '/legal']);
		const click = (name: string): void => {
			act(() => {
				screen.getByRole('link', { name }).click();
			});
		};

		click('Privacy policy');
		const [type, key, address] = shown();
		expect([type, address]).toEqual(['PUSH', '/legal#privacy-policy']);
		expect(key).not.toBe('first');
		expect(window.location.hash).toBe('#privacy-policy');

		click('Privacy policy');
		const [again, againKey, againAddress] = shown();
		expect([again, againAddress]).toEqual(['REPLACE', '/legal#privacy-policy']);
		expect(againKey, 'a new location for the same address').not.toBe(key);

		click('Terms of use');
		const [next, nextKey, nextAddress] = shown();
		expect([next, nextAddress]).toEqual(['PUSH', '/legal#terms-of-use']);
		expect([key, againKey]).not.toContain(nextKey);
		expect(window.history.length, 'one entry per link to another fragment').toBe(length + 2);
	});
});
