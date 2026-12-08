import { describe, expect, it } from 'vitest';
import { FakeAudioContext } from '../test/fake-web-audio.ts';
import { CRACKLE, TICK } from './design.ts';
import { createTextureBuffers, normalizePeak, renderClick, renderCrackle } from './noise.ts';
import { createRandom } from './random.ts';

function peak(samples: Float32Array): number {
	return samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
}

function rms(samples: Float32Array): number {
	return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
}

describe('renderCrackle', () => {
	it('is deterministic for a seed and peak-normalised', () => {
		const first = renderCrackle(48000, 48000, createRandom(1));
		const second = renderCrackle(48000, 48000, createRandom(1));
		expect(first).toEqual(second);
		expect(peak(first)).toBeCloseTo(1, 6);
		expect(first.every(Number.isFinite)).toBe(true);
	});

	it('is sparse: pops stand well above a faint hiss', () => {
		const samples = renderCrackle(48000, 48000, createRandom(2));
		const crestFactor = peak(samples) / rms(samples);
		expect(crestFactor).toBeGreaterThan(6);
		const loud = samples.filter((sample) => Math.abs(sample) > 0.3).length;
		expect(loud).toBeLessThan(samples.length * 0.01);
	});

	it('handles an empty length', () => {
		expect(renderCrackle(0, 48000, createRandom(3))).toHaveLength(0);
	});
});

describe('renderClick', () => {
	it('decays within its length', () => {
		const samples = renderClick(576, 48000, createRandom(4), 0.0008);
		expect(peak(samples)).toBeCloseTo(1, 6);
		expect(peak(samples.subarray(0, 96))).toBeCloseTo(1, 6);
		expect(peak(samples.subarray(400))).toBeLessThan(0.01);
	});
});

describe('normalizePeak', () => {
	it('leaves silence untouched', () => {
		const samples = new Float32Array(4);
		normalizePeak(samples);
		expect([...samples]).toEqual([0, 0, 0, 0]);
	});
});

describe('createTextureBuffers', () => {
	it('creates the crackle textures and tick variants once, at the context rate', () => {
		const context = new FakeAudioContext(44100);
		const textures = createTextureBuffers(context, createRandom(5));
		expect(textures.crackle).toHaveLength(CRACKLE.bufferCount);
		expect(textures.ticks).toHaveLength(TICK.bufferCount);
		for (const buffer of textures.crackle) {
			expect(buffer.length).toBe(44100);
			expect(buffer.sampleRate).toBe(44100);
		}
		for (const buffer of textures.ticks) {
			expect(buffer.length).toBe(Math.round(TICK.bufferLengthS * 44100));
			expect(peak(buffer.getChannelData(0))).toBeCloseTo(1, 6);
		}
		expect(context.buffers).toHaveLength(CRACKLE.bufferCount + TICK.bufferCount);
	});
});
