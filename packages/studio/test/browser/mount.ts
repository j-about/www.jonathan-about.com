/** Mounts a render function as a Vue app in a detached element, for composable tests. */
import { type App, createApp, defineComponent, type Plugin, type VNodeChild } from 'vue';

export interface MountedApp {
	readonly element: HTMLElement;
	unmount(): void;
}

export function mountSetup(
	setup: () => () => VNodeChild,
	plugins: readonly Plugin[] = [],
): MountedApp {
	const element = document.createElement('div');
	document.body.append(element);
	const app: App = createApp(defineComponent({ setup }));
	for (const plugin of plugins) {
		app.use(plugin);
	}
	app.mount(element);
	return {
		element,
		unmount() {
			app.unmount();
			element.remove();
		},
	};
}
