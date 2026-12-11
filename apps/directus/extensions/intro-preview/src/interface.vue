<script setup lang="ts">
/**
 * Preview of phases 3 to 5 of the intro (title, blinking cursor, boot
 * messages) in the website's terminal face and colours, computed from the
 * values of the intro settings form, saved or not.
 *
 * The timeline comes from `computeIntroTimeline`; when it refuses the values,
 * a notice words the problem of its error in the Studio language instead of
 * the preview. An empty Title field stands for the profile name in capitals,
 * read with the Studio's API client. A title longer than the intro can set on
 * one line on the smallest phones gets a warning that says how to shorten it.
 * With reduced motion, the screen shows the title and every boot message at
 * once.
 */
import { useApi } from '@directus/extensions-sdk';
import { advanceEm, terminalFont } from '@jonathan-about/fonts';
import {
	computeIntroTimeline,
	INTRO_TITLE_MAX_CHARACTERS,
	type IntroTimeline,
	IntroTimingError,
	type IntroTimingProblem,
	introTimingFromContent,
	introTitleLength,
} from '@jonathan-about/shared/intro';
import {
	terminalStyle,
	usePrefersReducedMotion,
	useStudioMessages,
	useTerminalFont,
} from '@jonathan-about/studio';
import { computed, inject, onMounted, type Ref, ref, useId, watch } from 'vue';
import { readTimingForm, titleTextOf } from './form.ts';
import { catalogue } from './messages.ts';
import { usePlayback } from './playback.ts';
import { defaultTitle, readProfileName } from './profile.ts';
import { frameAt, type PreviewFrame, previewSchedule, titleCells } from './schedule.ts';

defineOptions({ inheritAttrs: false });

/** Largest share of the screen width the title may take. */
const TITLE_MAX_WIDTH_CQW = 90;
/** Largest title size: 8 % of the screen height, as a share of its width. */
const TITLE_MAX_SIZE_CQW = 4.5;
/** Progress shown to the nearest tenth of a second. */
const PROGRESS_STEP_MS = 100;

type ProfileState =
	| { readonly status: 'loading' }
	| { readonly status: 'ready'; readonly name: string }
	| { readonly status: 'failed' };

const values = inject<Ref<unknown> | undefined>('values', undefined);
const api = useApi();
const { messages, locale } = useStudioMessages(catalogue);
const reducedMotion = usePrefersReducedMotion();
const fontState = useTerminalFont();
const screenStyle = terminalStyle();
const captionId = useId();

const profile = ref<ProfileState>({ status: 'loading' });
onMounted(() => {
	readProfileName(api).then(
		(name) => {
			profile.value = { status: 'ready', name };
		},
		() => {
			profile.value = { status: 'failed' };
		},
	);
});

const reading = computed(() => readTimingForm(values?.value));
const titleText = computed(() => titleTextOf(values?.value));
const title = computed(() => {
	if (titleText.value !== null) {
		return titleText.value;
	}
	return profile.value.status === 'ready' ? defaultTitle(profile.value.name) : null;
});

type TimelineResult =
	| { readonly ok: true; readonly timeline: IntroTimeline; readonly blinkHalfPeriodMs: number }
	| { readonly ok: false; readonly problem: IntroTimingProblem | null };

const timelineResult = computed((): TimelineResult => {
	const current = reading.value;
	if (!current.ok) {
		return { ok: false, problem: null };
	}
	try {
		return {
			ok: true,
			timeline: computeIntroTimeline(introTimingFromContent(current.content)),
			blinkHalfPeriodMs: current.content.cursor_blink_half_period_ms,
		};
	} catch (error) {
		if (error instanceof IntroTimingError) {
			return { ok: false, problem: error.problem };
		}
		throw error;
	}
});

const titleLength = computed(() => (title.value === null ? 0 : introTitleLength(title.value)));
const titleTooLong = computed(() => titleLength.value > INTRO_TITLE_MAX_CHARACTERS);

const cells = computed(() => (title.value === null ? [] : titleCells(title.value)));
const letterCount = computed(() => cells.value.filter((cell) => cell.kind === 'letter').length);

const schedule = computed(() => {
	const result = timelineResult.value;
	if (!result.ok || letterCount.value === 0) {
		return null;
	}
	return previewSchedule(result.timeline, result.blinkHalfPeriodMs, letterCount.value);
});

const durationMs = computed(() =>
	schedule.value === null ? 0 : schedule.value.endMs - schedule.value.startMs,
);
const playback = usePlayback(durationMs);
const { state, elapsedMs } = playback;

watch(schedule, (current) => {
	if (current === null) {
		playback.stop();
	}
});

const frame = computed((): PreviewFrame | null => {
	const current = schedule.value;
	if (current === null) {
		return null;
	}
	if (state.value === 'stopped') {
		const lettersIn = timelineResult.value.ok
			? timelineResult.value.timeline.cues.lettersInEndMs
			: current.startMs;
		return frameAt(current, lettersIn);
	}
	return frameAt(current, current.startMs + elapsedMs.value);
});

const titleFontSize = computed(() => {
	const cellCount = Math.max(1, cells.value.length);
	const fitting = TITLE_MAX_WIDTH_CQW / (cellCount * advanceEm(terminalFont.metrics));
	return `${Math.min(TITLE_MAX_SIZE_CQW, fitting)}cqw`;
});

const visibleLetters = computed(() => {
	const current = frame.value;
	if (reducedMotion.value) {
		return cells.value.map(() => true);
	}
	return current?.scene === 'title' ? current.visibleLetters : [];
});

const bootTexts = computed(() =>
	timelineResult.value.ok ? timelineResult.value.timeline.messages.map(({ text }) => text) : [],
);

const millisecondFormat = computed(
	() =>
		new Intl.NumberFormat(locale.value, {
			style: 'unit',
			unit: 'millisecond',
			unitDisplay: 'short',
			maximumFractionDigits: 0,
		}),
);
const formatMs = (value: number): string => millisecondFormat.value.format(value);

const progress = computed(() => {
	const elapsed = Math.floor(elapsedMs.value / PROGRESS_STEP_MS) * PROGRESS_STEP_MS;
	return messages.value.progress(formatMs(elapsed), formatMs(durationMs.value));
});

const sceneStatus = computed(() => {
	const scene = messages.value.scene;
	if (schedule.value === null) {
		return '';
	}
	switch (state.value) {
		case 'stopped':
			return scene.ready;
		case 'paused':
			return scene.paused;
		case 'ended':
			return scene.ended;
		case 'playing':
			break;
	}
	const current = frame.value;
	if (current?.scene === 'cursor') {
		return scene.cursor;
	}
	if (current?.scene === 'message') {
		return scene.message(current.index + 1, schedule.value.messages.length);
	}
	return current?.scene === 'title' ? scene.title : scene.ended;
});

const issues = computed(() =>
	reading.value.ok ? [] : reading.value.issues.map((issue) => messages.value.issue(issue)),
);
const timingError = computed(() => {
	const result = timelineResult.value;
	return result.ok || result.problem === null
		? null
		: messages.value.timingProblem(result.problem, formatMs);
});
const profileFailed = computed(
	() => titleText.value === null && profile.value.status === 'failed',
);
const profileLoading = computed(
	() => titleText.value === null && profile.value.status === 'loading',
);

const playLabel = computed(() => {
	if (state.value === 'playing') {
		return messages.value.pause;
	}
	return state.value === 'paused' ? messages.value.resume : messages.value.play;
});

function togglePlay(): void {
	if (state.value === 'playing') {
		playback.pause();
	} else {
		playback.play();
	}
}

const summaryRows = computed(() => {
	const current = schedule.value;
	if (current === null || !timelineResult.value.ok) {
		return [];
	}
	const { phase3, phase4, phase5 } = current;
	return [
		{ id: 3, span: phase3 },
		{ id: 4, span: phase4 },
		{ id: 5, span: phase5 },
	] as const;
});
</script>

<template>
	<div class="intro-preview">
		<div class="notices" role="status">
			<v-notice
				v-if="issues.length > 0"
				type="danger"
				multiline
				indent-content
				data-testid="intro-preview-issues"
			>
				<template #title>{{ messages.invalidTitle }}</template>
				<ul class="issue-list">
					<li v-for="issue in issues" :key="issue">{{ issue }}</li>
				</ul>
			</v-notice>
			<v-notice
				v-else-if="timingError !== null"
				type="danger"
				multiline
				indent-content
				data-testid="intro-preview-timing-error"
			>
				<template #title>{{ messages.timingErrorTitle }}</template>
				{{ timingError }}
			</v-notice>
			<v-notice
				v-if="titleTooLong"
				type="warning"
				multiline
				indent-content
				data-testid="intro-preview-title-length"
			>
				<template #title>{{ messages.titleTooLongTitle }}</template>
				{{ messages.titleTooLong(titleText === null ? 'profile' : 'field', titleLength) }}
			</v-notice>
			<v-notice
				v-if="profileFailed"
				type="warning"
				multiline
				indent-content
				data-testid="intro-preview-profile-error"
			>
				<template #title>{{ messages.profileFailedTitle }}</template>
				{{ messages.profileFailedBody }}
			</v-notice>
		</div>

		<v-notice
			v-if="reducedMotion"
			type="info"
			multiline
			indent-content
			data-testid="intro-preview-reduced-motion"
		>
			<template #title>{{ messages.reducedMotionTitle }}</template>
			{{ messages.reducedMotionBody }}
		</v-notice>

		<figure class="preview">
			<figcaption :id="captionId" class="caption">{{ messages.caption }}</figcaption>
			<div class="screen" :style="screenStyle" aria-hidden="true" data-testid="intro-preview-screen">
				<template v-if="reducedMotion">
					<div class="still" data-testid="intro-preview-still">
						<p class="title-line" :style="{ fontSize: titleFontSize }">
							<span
								v-for="(cell, index) in cells"
								:key="index"
								class="cell"
							>{{ cell.kind === 'letter' ? cell.char : ' ' }}</span>
						</p>
						<p class="still-terminal">
							<span v-for="(text, index) in bootTexts" :key="index" class="still-line">{{ text }}</span>
							<span class="cursor"></span>
						</p>
					</div>
				</template>
				<template v-else-if="frame !== null">
					<div v-if="frame.scene === 'title'" class="title-layer">
						<p class="title-line" :style="{ fontSize: titleFontSize }" data-testid="intro-preview-title">
							<span
								v-for="(cell, index) in cells"
								:key="index"
								class="cell"
								:class="{ hidden: cell.kind === 'letter' && !visibleLetters[cell.letterIndex] }"
							>{{ cell.kind === 'letter' ? cell.char : ' ' }}</span>
						</p>
					</div>
					<p
						v-else-if="frame.scene === 'cursor' || frame.scene === 'message'"
						class="terminal"
						data-testid="intro-preview-terminal"
					>
						<span v-if="frame.scene === 'message'" class="typed">{{ frame.text }}</span>
						<span class="cursor" :class="{ off: !frame.cursorVisible }" data-testid="intro-preview-cursor"></span>
					</p>
				</template>
			</div>
		</figure>

		<p v-if="profileLoading" class="note">{{ messages.profileLoading }}</p>

		<div v-if="!reducedMotion" class="controls">
			<v-button
				:disabled="schedule === null"
				data-testid="intro-preview-play"
				@click="togglePlay"
			>
				{{ playLabel }}
			</v-button>
			<v-button
				secondary
				:disabled="state === 'stopped'"
				data-testid="intro-preview-stop"
				@click="playback.stop"
			>
				{{ messages.stop }}
			</v-button>
			<v-button
				secondary
				:disabled="schedule === null"
				data-testid="intro-preview-replay"
				@click="playback.replay"
			>
				{{ messages.replay }}
			</v-button>
			<p v-if="timelineResult.ok" class="progress" data-testid="intro-preview-progress">{{ progress }}</p>
		</div>

		<p class="scene-status" role="status" data-testid="intro-preview-status">{{ sceneStatus }}</p>

		<dl v-if="title !== null" class="title-summary">
			<dt>{{ messages.titleLabel }}</dt>
			<dd>
				<span class="mono" data-testid="intro-preview-title-text">{{ title }}</span>
				({{ titleText === null ? messages.titleFromProfile : messages.titleFromField }})
			</dd>
		</dl>

		<table v-if="summaryRows.length > 0 && timelineResult.ok" class="summary" data-testid="intro-preview-summary">
			<caption>{{ messages.summaryCaption }}</caption>
			<thead>
				<tr>
					<th scope="col">{{ messages.summaryPhase }}</th>
					<th scope="col">{{ messages.summaryStart }}</th>
					<th scope="col">{{ messages.summaryDuration }}</th>
				</tr>
			</thead>
			<tbody>
				<tr v-for="row in summaryRows" :key="row.id">
					<th scope="row">{{ messages.phaseName[row.id] }}</th>
					<td>{{ formatMs(row.span.startMs) }}</td>
					<td>{{ formatMs(row.span.endMs - row.span.startMs) }}</td>
				</tr>
				<tr>
					<th scope="row">{{ messages.wholeIntro }}</th>
					<td>{{ formatMs(0) }}</td>
					<td>{{ formatMs(timelineResult.timeline.totalMs) }}</td>
				</tr>
			</tbody>
		</table>

		<ol v-if="timelineResult.ok" class="boot-list" data-testid="intro-preview-messages">
			<li v-for="message in timelineResult.timeline.messages" :key="message.index">
				<span class="mono">{{ message.text }}</span>
				<span class="boot-timing">
					{{
						messages.messageRow(
							message.index + 1,
							formatMs(message.typingEndMs - message.startMs),
							formatMs(message.endMs - message.typingEndMs),
						)
					}}
				</span>
			</li>
		</ol>

		<p v-if="fontState === 'failed'" class="note" role="status">{{ messages.fontError }}</p>
	</div>
</template>

<style scoped>
.intro-preview {
	display: grid;
	gap: 0.75rem;
	min-inline-size: 0;
	color: var(--theme--foreground);
	font-family: var(--theme--fonts--sans--font-family);
}

.notices {
	display: grid;
	gap: 0.5rem;
}

.notices:empty {
	display: none;
}

/* Puts the title of a multiline notice on its own line, as the Studio does in its own forms. */
.intro-preview :deep(.v-notice.multiline .v-notice-title) {
	inline-size: 100%;
}

.issue-list {
	margin: 0;
	padding-inline-start: 1.25rem;
}

.preview {
	display: grid;
	gap: 0.25rem;
	margin: 0;
}

.caption {
	color: var(--theme--foreground-subdued);
}

.screen {
	position: relative;
	box-sizing: border-box;
	inline-size: 100%;
	max-inline-size: 960px;
	aspect-ratio: 16 / 9;
	overflow: hidden;
	color: var(--ja-terminal-text);
	font-family: var(--ja-terminal-font-family);
	font-weight: 400;
	font-synthesis-weight: none;
	background-color: var(--ja-terminal-background);
	border-radius: 0;
	container-type: inline-size;
}

.title-layer {
	position: absolute;
	inset: 0;
	display: grid;
	place-items: center;
}

.title-line {
	margin: 0;
	line-height: normal;
	white-space: pre;
	text-shadow: var(--ja-terminal-text-shadow);
}

.cell.hidden {
	visibility: hidden;
}

.terminal {
	position: absolute;
	inset-block-start: 11.25cqw;
	inset-inline: 6cqw 5cqw;
	margin: 0;
	font-size: 2.3625cqw;
	line-height: 1.3;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	text-shadow: var(--ja-terminal-text-shadow);
}

.cursor {
	display: inline-block;
	inline-size: 1ch;
	block-size: 1.1em;
	vertical-align: text-bottom;
	background-color: var(--ja-terminal-cursor);
	box-shadow: 0 0 0.3em var(--ja-terminal-glow);
}

.cursor.off {
	visibility: hidden;
}

.still {
	position: absolute;
	inset: 0;
	display: grid;
	grid-template-rows: 1fr 1fr;
	align-items: center;
	justify-items: center;
	padding-inline: 6cqw 5cqw;
}

.still-terminal {
	justify-self: stretch;
	align-self: start;
	margin: 0;
	font-size: 2.3625cqw;
	line-height: 1.3;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	text-shadow: var(--ja-terminal-text-shadow);
}

.still-line {
	display: block;
}

.controls {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem;
	align-items: center;
}

.progress,
.scene-status,
.note {
	margin: 0;
	color: var(--theme--foreground-subdued);
}

.progress {
	font-variant-numeric: tabular-nums;
}

.scene-status:empty {
	display: none;
}

.title-summary {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem;
	margin: 0;
}

.title-summary dt {
	font-weight: 600;
}

.title-summary dd {
	margin: 0;
}

.mono {
	font-family: var(--theme--fonts--monospace--font-family);
}

.summary {
	border-collapse: collapse;
	font-variant-numeric: tabular-nums;
}

.summary caption {
	padding-block-end: 0.25rem;
	color: var(--theme--foreground-subdued);
	text-align: start;
}

.summary th,
.summary td {
	padding: 0.25rem 1rem 0.25rem 0;
	text-align: start;
	border-block-end: var(--theme--border-width) solid var(--theme--border-color-subdued);
}

.summary td,
.summary thead th + th {
	text-align: end;
}

.boot-list {
	display: grid;
	gap: 0.25rem;
	margin: 0;
	padding-inline-start: 1.5rem;
}

.boot-timing {
	display: block;
	color: var(--theme--foreground-subdued);
}
</style>
