/**
 * Contracts of the Studio components the extensions render, `v-button` and
 * `v-notice`, which the Directus 12.7.0 Studio registers globally.
 *
 * Each contract is a minimal Vue component with the props, events and slots
 * of the Studio component that the extensions use, rendering the same
 * elements. Its type is declared as the global component, so that vue-tsc
 * checks the extension templates against it, and unit tests register it in
 * place of the Studio component.
 */
import { defineComponent, h, type PropType } from 'vue';

export type NoticeType = 'normal' | 'info' | 'success' | 'warning' | 'danger';
export type ButtonKind = 'normal' | 'info' | 'success' | 'warning' | 'danger';

export const VButton = defineComponent({
	name: 'VButton',
	props: {
		disabled: { type: Boolean, default: false },
		secondary: { type: Boolean, default: false },
		small: { type: Boolean, default: false },
		kind: { type: String as PropType<ButtonKind>, default: 'normal' },
	},
	emits: {
		click: (event: MouseEvent) => event instanceof MouseEvent,
	},
	setup(props, { emit, slots }) {
		return () =>
			h('div', { class: 'v-button' }, [
				h(
					'button',
					{
						type: 'button',
						class: 'button',
						disabled: props.disabled,
						onClick: (event: MouseEvent) => emit('click', event),
					},
					slots.default?.(),
				),
			]);
	},
});

export const VNotice = defineComponent({
	name: 'VNotice',
	props: {
		type: { type: String as PropType<NoticeType>, default: 'info' },
		/** Puts the title on its own line, above the content. */
		multiline: { type: Boolean, default: false },
		/** Aligns the content with the title, after the icon. */
		indentContent: { type: Boolean, default: false },
	},
	setup(props, { slots }) {
		return () =>
			h('div', { class: ['v-notice', props.type, { multiline: props.multiline }] }, [
				h('div', { class: 'v-notice-title' }, slots.title?.()),
				slots.default === undefined
					? null
					: h(
							'div',
							{ class: ['v-notice-content', { indent: props.indentContent }] },
							slots.default(),
						),
			]);
	},
});

/** Contracts to register as global components in unit tests. */
export const studioComponents = {
	'v-button': VButton,
	'v-notice': VNotice,
} as const;

declare module 'vue' {
	export interface GlobalComponents {
		VButton: typeof VButton;
		VNotice: typeof VNotice;
	}
}
