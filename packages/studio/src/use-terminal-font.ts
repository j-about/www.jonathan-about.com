/** Loading state of the terminal face for a component that previews terminal text. */
import { onMounted, type Ref, readonly, ref } from 'vue';
import { registerTerminalFont } from './terminal-font.ts';

export type TerminalFontState = 'loading' | 'ready' | 'failed';

/**
 * Registers the terminal face when the component mounts. Until it is ready,
 * the preview draws with the fallback faces of the stack, which have the same
 * advance width. Call it during `setup`.
 */
export function useTerminalFont(): Readonly<Ref<TerminalFontState>> {
	const state = ref<TerminalFontState>('loading');
	onMounted(() => {
		registerTerminalFont().then(
			() => {
				state.value = 'ready';
			},
			() => {
				state.value = 'failed';
			},
		);
	});
	return readonly(state);
}
