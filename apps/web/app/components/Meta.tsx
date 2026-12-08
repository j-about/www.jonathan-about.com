/**
 * Renders metadata descriptors (`app/lib/seo.ts`) as elements of `<head>`.
 * JSON-LD is serialised so that content can never close its script element.
 */

import type { ReactNode } from 'react';
import { type MetaDescriptor, serialiseJsonForScript } from '../lib/seo.ts';

function MetaElement({ descriptor }: { readonly descriptor: MetaDescriptor }): ReactNode {
	if ('title' in descriptor) {
		return <title>{descriptor.title}</title>;
	}
	if ('script:ld+json' in descriptor) {
		return (
			<script
				type="application/ld+json"
				dangerouslySetInnerHTML={{ __html: serialiseJsonForScript(descriptor['script:ld+json']) }}
			/>
		);
	}
	if ('tagName' in descriptor) {
		return <link rel={descriptor.rel} href={descriptor.href} />;
	}
	if ('property' in descriptor) {
		return <meta property={descriptor.property} content={descriptor.content} />;
	}
	return <meta name={descriptor.name} content={descriptor.content} />;
}

function descriptorKey(descriptor: MetaDescriptor): string {
	if ('title' in descriptor) {
		return 'title';
	}
	if ('script:ld+json' in descriptor) {
		return 'script:ld+json';
	}
	if ('tagName' in descriptor) {
		return `link:${descriptor.rel}`;
	}
	return 'property' in descriptor ? `property:${descriptor.property}` : `name:${descriptor.name}`;
}

export function Meta({
	descriptors,
}: {
	readonly descriptors: readonly MetaDescriptor[];
}): ReactNode {
	return descriptors.map((descriptor) => (
		<MetaElement key={descriptorKey(descriptor)} descriptor={descriptor} />
	));
}
