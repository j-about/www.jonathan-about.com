/**
 * The visitor's `prefers-reduced-motion` preference, kept up to date while
 * the component that reads it is mounted.
 */
import { onScopeDispose, type Ref, readonly, ref } from 'vue';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Whether reduced motion is requested. Call it during `setup`. */
export function usePrefersReducedMotion(): Readonly<Ref<boolean>> {
	const query = window.matchMedia(REDUCED_MOTION_QUERY);
	const reduced = ref(query.matches);
	const update = (event: MediaQueryListEvent): void => {
		reduced.value = event.matches;
	};
	query.addEventListener('change', update);
	onScopeDispose(() => {
		query.removeEventListener('change', update);
	});
	return readonly(reduced);
}
