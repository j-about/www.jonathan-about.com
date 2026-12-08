/**
 * Offline rendering of the voices: builds the engine's master chain and one
 * voice on an OfflineAudioContext and returns the rendered mono samples.
 */
import { TICK } from '../src/design.ts';
import { dbToGain } from '../src/levels.ts';
import { createRelayBuffer, createTextureBuffers } from '../src/noise.ts';
import { createRandom } from '../src/random.ts';
import {
	createMasterChain,
	playCrackle,
	playPowerOn,
	playTick,
	startHum,
} from '../src/synthesis.ts';
import type { BaseAudioContextLike } from '../src/web-audio.ts';
import type { Rendering, RenderRequest } from './api.ts';

/** Start time of one-shot voices, so that their attack is fully rendered. */
const START_S = 0.01;

export async function renderOffline(request: RenderRequest): Promise<Rendering> {
	const offline = new OfflineAudioContext({
		numberOfChannels: 1,
		length: Math.round(request.seconds * request.sampleRate),
		sampleRate: request.sampleRate,
	});
	const context: BaseAudioContextLike = offline;
	const master = createMasterChain(context, 1);
	const random = createRandom(request.seed);
	const end = request.seconds - 0.05;

	const ticks = (): void => {
		const textures = createTextureBuffers(context, random);
		for (let time = START_S, index = 0; time < end; time += TICK.minIntervalS, index += 1) {
			const buffer = textures.ticks[index % textures.ticks.length] ?? textures.ticks[0];
			playTick(context, master.tickInput, buffer, time, random);
		}
	};
	const crackle = (): void => {
		const textures = createTextureBuffers(context, random);
		playCrackle(context, master.input, textures.crackle[0], START_S, end - START_S, random);
	};

	switch (request.voice) {
		case 'hum':
			startHum(context, master.input, 0);
			break;
		case 'power-on':
			playPowerOn(context, master.input, START_S, createRelayBuffer(context, random));
			break;
		case 'crackle':
			crackle();
			break;
		case 'ticks':
			ticks();
			break;
		case 'mix':
			startHum(context, master.input, 0);
			playPowerOn(context, master.input, START_S, createRelayBuffer(context, random));
			crackle();
			ticks();
			break;
		case 'sine': {
			const oscillator = context.createOscillator();
			oscillator.frequency.value = request.frequencyHz ?? 1000;
			const level = context.createGain();
			level.gain.value = dbToGain(request.levelDbfs ?? -18);
			oscillator.connect(level);
			level.connect(master.input);
			oscillator.start(0);
			break;
		}
	}

	const buffer = await offline.startRendering();
	return { sampleRate: buffer.sampleRate, samples: Array.from(buffer.getChannelData(0)) };
}
