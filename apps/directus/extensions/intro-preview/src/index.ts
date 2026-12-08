import { defineInterface } from '@directus/extensions-sdk';
import InterfaceComponent from './interface.vue';

export default defineInterface({
	id: 'intro-preview',
	name: 'Intro preview',
	icon: 'movie',
	description: 'Replays the intro title and boot messages from the values of the form.',
	component: InterfaceComponent,
	types: ['alias'],
	localTypes: ['presentation'],
	group: 'presentation',
	options: null,
});
