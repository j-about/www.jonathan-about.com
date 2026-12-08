import { defineInterface } from '@directus/extensions-sdk';
import InterfaceComponent from './interface.vue';

export default defineInterface({
	id: 'ascii-art',
	name: 'ASCII art',
	icon: 'terminal',
	description: 'Monospace editor with a preview in the terminal face of the website.',
	component: InterfaceComponent,
	types: ['text'],
	group: 'standard',
	options: null,
});
