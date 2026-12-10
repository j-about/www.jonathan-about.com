<script setup lang="ts">
/**
 * ASCII art editor: a monospace textarea, the size of the drawing in terminal
 * columns and rows, a warning when it is wider than the smallest screen, and a
 * preview in the website's terminal face, colours and size, with the website's
 * row height and tab stops. The size, the warning and the preview describe the
 * drawing as the website draws it (`drawnArt`): without the whitespace at line
 * ends and the blank lines at its start and end, which the stored text keeps.
 *
 * The textarea is styled with the theme tokens of the Studio's text areas.
 * Only user input emits a value, so a stored drawing that is not edited stays
 * as it is.
 */
import {
	ASCII_ART_LINE_HEIGHT,
	drawnArt,
	SMALLEST_VIEWPORT,
	SMALLEST_VIEWPORT_COLUMNS,
	TAB_SIZE,
	TERMINAL_FONT_SIZE_PX,
} from '@jonathan-about/shared/terminal';
import {
	fieldLabelOf,
	terminalStyle,
	useStudioMessages,
	useTerminalFont,
} from '@jonathan-about/studio';
import { computed, useId } from 'vue';
import { linesOf, measureArt, toEditorText, toStoredText } from './art.ts';
import { catalogue } from './messages.ts';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
	defineProps<{
		value?: string | null;
		disabled?: boolean;
		nonEditable?: boolean;
		fieldData?: unknown;
	}>(),
	{ value: null, disabled: false, nonEditable: false },
);

const emit = defineEmits<{ input: [value: string | null] }>();

const MIN_EDITOR_ROWS = 6;
const MAX_EDITOR_ROWS = 30;

const { messages } = useStudioMessages(catalogue);
const fontState = useTerminalFont();
const previewStyle = terminalStyle();
/** Tab stops of the editor and the preview, as the website renders them. */
const tabStyle = { tabSize: String(TAB_SIZE) };
/** The drawing as the website renders it: its tab stops and row height. */
const artStyle = { ...tabStyle, lineHeight: String(ASCII_ART_LINE_HEIGHT) };

const editorId = useId();
const sizeId = useId();
const warningId = useId();
const captionId = useId();

const editorText = computed(() => toEditorText(props.value ?? ''));
/** The drawing as the website draws it. */
const drawnText = computed(() => drawnArt(editorText.value).lines.join('\n'));
const measures = computed(() => measureArt(props.value ?? '', SMALLEST_VIEWPORT_COLUMNS));
const tooWide = computed(() => measures.value.columns > SMALLEST_VIEWPORT_COLUMNS);
const editorLabel = computed(() => fieldLabelOf(props.fieldData) ?? messages.value.editorLabel);
const editorRows = computed(() =>
	Math.min(MAX_EDITOR_ROWS, Math.max(MIN_EDITOR_ROWS, linesOf(editorText.value).length + 1)),
);
const describedBy = computed(() => (tooWide.value ? `${sizeId} ${warningId}` : sizeId));

const sizeDetails = computed(() => {
	const { lineEnding, tabs, blankEdgeLines, trailingWhitespace } = measures.value;
	const details: string[] = [];
	if (lineEnding !== 'none') {
		details.push(messages.value.lineEnding[lineEnding]);
	}
	if (tabs > 0) {
		details.push(messages.value.tabs(tabs, TAB_SIZE));
	}
	if (blankEdgeLines > 0) {
		details.push(messages.value.blankEdgeLines(blankEdgeLines));
	}
	if (trailingWhitespace) {
		details.push(messages.value.trailingWhitespace);
	}
	return details;
});

function onInput(event: Event): void {
	const target = event.target;
	if (!(target instanceof HTMLTextAreaElement)) {
		return;
	}
	emit('input', target.value === '' ? null : toStoredText(target.value, props.value));
}
</script>

<template>
	<div class="ascii-art">
		<textarea
			:id="editorId"
			class="editor"
			:style="tabStyle"
			:value="editorText"
			:rows="editorRows"
			:disabled="disabled || nonEditable"
			:aria-label="editorLabel"
			:aria-describedby="describedBy"
			wrap="off"
			spellcheck="false"
			autocomplete="off"
			autocapitalize="off"
			data-testid="ascii-art-editor"
			@input="onInput"
		></textarea>

		<p :id="sizeId" class="size" data-testid="ascii-art-size">
			<span>{{ messages.size(measures.columns, measures.rows) }}</span>
			<span v-for="detail in sizeDetails" :key="detail"> · {{ detail }}</span>
		</p>

		<div role="status" class="width-status">
			<v-notice
				v-if="tooWide"
				:id="warningId"
				type="warning"
				multiline
				indent-content
				data-testid="ascii-art-warning"
			>
				<template #title>
					{{ messages.tooWideTitle(measures.columns, SMALLEST_VIEWPORT_COLUMNS) }}
				</template>
				{{
					messages.tooWideBody(
						SMALLEST_VIEWPORT.width,
						SMALLEST_VIEWPORT.height,
						measures.linesOverLimit,
					)
				}}
			</v-notice>
		</div>

		<figure class="preview" :style="previewStyle">
			<figcaption :id="captionId" class="caption">
				{{ messages.previewCaption(TERMINAL_FONT_SIZE_PX) }}
			</figcaption>
			<!-- biome-ignore lint/a11y/noNoninteractiveTabindex: the screen scrolls wide drawings, and keyboard users scroll it once it has focus -->
			<section tabindex="0" class="screen" :aria-labelledby="captionId" data-testid="ascii-art-screen">
				<div v-if="drawnText !== ''" class="page">
					<pre class="art" :style="artStyle" data-testid="ascii-art-preview">{{ drawnText }}</pre>
					<span
						v-if="tooWide"
						class="limit"
						:title="messages.limitGuide(SMALLEST_VIEWPORT_COLUMNS)"
						:style="{ insetInlineStart: `${SMALLEST_VIEWPORT_COLUMNS}ch` }"
						aria-hidden="true"
					></span>
				</div>
				<p v-else class="empty">{{ messages.empty }}</p>
			</section>
		</figure>

		<p v-if="fontState === 'failed'" class="font-error" role="status">
			{{ messages.fontError }}
		</p>
	</div>
</template>

<style scoped>
.ascii-art {
	display: grid;
	gap: 0.5rem;
	min-inline-size: 0;
}

.editor {
	display: block;
	box-sizing: border-box;
	inline-size: 100%;
	padding: var(--theme--form--field--input--padding);
	color: var(--theme--form--field--input--foreground, var(--theme--foreground));
	font-family: var(--theme--fonts--monospace--font-family);
	line-height: 1.5;
	white-space: pre;
	overflow-wrap: normal;
	background-color: var(--theme--form--field--input--background);
	border: var(--theme--border-width) solid var(--theme--form--field--input--border-color);
	border-radius: var(--theme--border-radius);
	resize: vertical;
	overflow: auto;
}

.editor:focus-visible {
	outline: var(--focus-ring-width, 2px) solid var(--theme--form--field--input--focus-ring-color);
	outline-offset: var(--focus-ring-offset-invert, -2px);
}

.editor:disabled {
	color: var(--theme--foreground-subdued);
	background-color: var(--theme--form--field--input--background-subdued);
}

.editor:hover:not(:disabled) {
	border-color: var(--theme--form--field--input--border-color-hover);
}

.size {
	margin: 0;
	color: var(--theme--foreground-subdued);
	font-family: var(--theme--fonts--sans--font-family);
}

.width-status:empty {
	display: none;
}

/* Puts the title of a multiline notice on its own line, as the Studio does in its own forms. */
.width-status :deep(.v-notice.multiline .v-notice-title) {
	inline-size: 100%;
}

.preview {
	margin: 0;
}

.caption {
	margin-block-end: 0.25rem;
	color: var(--theme--foreground-subdued);
	font-family: var(--theme--fonts--sans--font-family);
}

.screen {
	box-sizing: border-box;
	max-inline-size: 100%;
	padding: 1rem;
	overflow: auto;
	color: var(--ja-terminal-text);
	font-family: var(--ja-terminal-font-family);
	font-size: var(--ja-terminal-font-size);
	font-weight: 400;
	font-synthesis-weight: none;
	line-height: normal;
	background-color: var(--ja-terminal-background);
	border-radius: 0;
}

.screen:focus-visible {
	outline: var(--focus-ring-width, 2px) solid var(--theme--primary);
	outline-offset: var(--focus-ring-offset, 2px);
}

.page {
	position: relative;
	inline-size: max-content;
}

.art {
	margin: 0;
	font: inherit;
	white-space: pre;
	text-shadow: var(--ja-terminal-text-shadow);
}

.limit {
	position: absolute;
	inset-block: 0;
	border-inline-start: 1px dashed var(--ja-terminal-glow);
}

.empty {
	margin: 0;
	text-shadow: var(--ja-terminal-text-shadow);
}

.font-error {
	margin: 0;
	color: var(--theme--foreground-subdued);
}
</style>
