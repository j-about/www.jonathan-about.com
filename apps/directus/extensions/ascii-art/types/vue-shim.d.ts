/**
 * Single-file components as seen by `tsc`, which cannot read `.vue` files;
 * vue-tsc checks the components themselves (see `tsconfig.vue.json`).
 */
declare module '*.vue' {
	import type { DefineComponent } from 'vue';

	const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
	export default component;
}
