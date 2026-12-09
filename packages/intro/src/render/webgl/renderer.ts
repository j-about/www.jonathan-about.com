/**
 * Three.js renderer: one instanced draw call for every glyph of the frame
 * (signed-distance-field atlas, additive glow, aperture grille and RGB
 * fringing), and full-screen passes for the tunnel and the bloom.
 */
import {
	AddEquation,
	BufferAttribute,
	BufferGeometry,
	CustomBlending,
	DataTexture,
	DynamicDrawUsage,
	GLSL3,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	OneFactor,
	OrthographicCamera,
	RawShaderMaterial,
	RedFormat,
	Scene,
	UnsignedByteType,
	Vector2,
	Vector3,
	WebGLRenderer,
} from 'three';
import type { Rgb } from '../../colors.ts';
import { paletteRgb } from '../../colors.ts';
import type { ResolvedContent } from '../../content.ts';
import type { RingGeometry } from '../../sequencer/trace.ts';
import {
	COLOR_STRIDE,
	type DisplayList,
	KIND_RAIN,
	KIND_SOLID,
	KIND_TERMINAL,
	KIND_TRACE,
} from '../display-list.ts';
import type { FrameRenderer } from '../frame-renderer.ts';
import { createRasterContext } from '../raster.ts';
import { eventLoopYield, runInSlices } from '../time-slicing.ts';
import { type AtlasEntry, type GlyphAtlas, glyphAtlasSteps } from './atlas.ts';
import {
	bloomFragmentShader,
	fullscreenVertexShader,
	glyphFragmentShader,
	glyphVertexShader,
	tunnelFragmentShader,
} from './shaders.ts';

function vector(color: Rgb): Vector3 {
	return new Vector3(color.r, color.g, color.b);
}

function additive(material: RawShaderMaterial): RawShaderMaterial {
	material.blending = CustomBlending;
	material.blendEquation = AddEquation;
	material.blendSrc = OneFactor;
	material.blendDst = OneFactor;
	material.transparent = true;
	material.depthTest = false;
	material.depthWrite = false;
	return material;
}

/** A triangle that covers the whole clip space. */
function fullscreenGeometry(): BufferGeometry {
	const geometry = new BufferGeometry();
	geometry.setAttribute(
		'position',
		new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
	);
	return geometry;
}

function atlasTexture(data: Uint8Array, width: number, height: number): DataTexture {
	const texture = new DataTexture(data, width, height, RedFormat, UnsignedByteType);
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.unpackAlignment = 1;
	texture.needsUpdate = true;
	return texture;
}

/** Thrown when no WebGL context can be created; the engine then uses Canvas 2D. */
export class WebGlUnavailableError extends Error {
	override readonly name = 'WebGlUnavailableError';
}

export class WebGlFrameRenderer implements FrameRenderer {
	readonly kind = 'webgl';
	readonly canvas: HTMLCanvasElement;
	readonly #renderer: WebGLRenderer;
	readonly #scene = new Scene();
	readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
	#texture: DataTexture;
	readonly #glyphGeometry = new InstancedBufferGeometry();
	readonly #glyphMaterial: RawShaderMaterial;
	readonly #glyphs: Mesh;
	readonly #fullscreen = fullscreenGeometry();
	readonly #tunnelMaterial: RawShaderMaterial;
	readonly #tunnel: Mesh;
	readonly #bloomMaterial: RawShaderMaterial;
	readonly #bloom: Mesh;
	#atlas: GlyphAtlas | null = null;
	/** Aborted by `dispose()`, which cancels a preparation in progress. */
	readonly #lifetime = new AbortController();
	readonly #viewport = new Vector2(1, 1);
	#capacity = 0;
	#rects = new InstancedBufferAttribute(new Float32Array(4), 4);
	#uvs = new InstancedBufferAttribute(new Float32Array(4), 4);
	#colors = new InstancedBufferAttribute(new Float32Array(4), 4);
	#glows = new InstancedBufferAttribute(new Float32Array(4), 4);
	/** The four instance attributes, kept in a list so that the frame loop does not build one. */
	#instanceAttributes: readonly InstancedBufferAttribute[] = [];

	/**
	 * @throws {WebGlUnavailableError} when the browser cannot create a WebGL 2 context.
	 */
	constructor(canvas: HTMLCanvasElement, capacity: number) {
		this.canvas = canvas;
		try {
			this.#renderer = new WebGLRenderer({
				canvas,
				alpha: false,
				antialias: false,
				depth: false,
				stencil: false,
				premultipliedAlpha: true,
				preserveDrawingBuffer: false,
				powerPreference: 'high-performance',
				failIfMajorPerformanceCaveat: false,
			});
		} catch (cause) {
			throw new WebGlUnavailableError('WebGL 2 is not available.', { cause });
		}
		this.#renderer.setClearColor(0x000000, 1);
		this.#renderer.autoClear = true;

		this.#texture = atlasTexture(new Uint8Array(1), 1, 1);

		/* Counter-clockwise once y points down on screen, so that the quads face the camera. */
		this.#glyphGeometry.setIndex([0, 2, 1, 2, 3, 1]);
		this.#glyphGeometry.setAttribute(
			'position',
			new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3),
		);
		this.#ensureCapacity(capacity);

		this.#glyphMaterial = additive(
			new RawShaderMaterial({
				glslVersion: GLSL3,
				vertexShader: glyphVertexShader,
				fragmentShader: glyphFragmentShader,
				uniforms: {
					uViewport: { value: this.#viewport },
					uAtlas: { value: this.#texture },
					uPixelRatio: { value: 1 },
					uGrille: { value: 0 },
					uTriadPx: { value: 1 },
					uGrilleOrigin: { value: 0 },
					uFringePx: { value: 0 },
				},
			}),
		);
		this.#glyphs = new Mesh(this.#glyphGeometry, this.#glyphMaterial);
		this.#glyphs.frustumCulled = false;
		this.#glyphs.renderOrder = 0;

		this.#tunnelMaterial = additive(
			new RawShaderMaterial({
				glslVersion: GLSL3,
				vertexShader: fullscreenVertexShader,
				fragmentShader: tunnelFragmentShader,
				uniforms: {
					uViewport: { value: this.#viewport },
					uPixelRatio: { value: 1 },
					uCenter: { value: new Vector2() },
					uHole: { value: new Vector2(1, 1) },
					uBrightness: { value: 0 },
					uOpen: { value: 0 },
					uTravel: { value: 0 },
					uLow: { value: vector(paletteRgb.tunnel) },
					uPeak: { value: vector(paletteRgb.tunnelPeak) },
					uCore: { value: vector(paletteRgb.tunnelPeakCore) },
				},
			}),
		);
		this.#tunnel = new Mesh(this.#fullscreen, this.#tunnelMaterial);
		this.#tunnel.frustumCulled = false;
		this.#tunnel.renderOrder = 1;

		this.#bloomMaterial = additive(
			new RawShaderMaterial({
				glslVersion: GLSL3,
				vertexShader: fullscreenVertexShader,
				fragmentShader: bloomFragmentShader,
				uniforms: {
					uViewport: { value: this.#viewport },
					uPixelRatio: { value: 1 },
					uCenter: { value: new Vector2() },
					uRadius: { value: 1 },
					uStreak: { value: 0 },
					uIntensity: { value: 0 },
					uColor: { value: vector(paletteRgb.bloom) },
					uHalo: { value: vector(paletteRgb.terminalGlow) },
				},
			}),
		);
		this.#bloom = new Mesh(this.#fullscreen, this.#bloomMaterial);
		this.#bloom.frustumCulled = false;
		this.#bloom.renderOrder = 2;

		this.#scene.add(this.#glyphs, this.#tunnel, this.#bloom);
	}

	#ensureCapacity(capacity: number): void {
		if (capacity <= this.#capacity) {
			return;
		}
		if (this.#capacity > 0) {
			/* Releases the GPU buffers of the smaller attributes; the geometry uploads again on use. */
			this.#glyphGeometry.dispose();
		}
		const create = (): InstancedBufferAttribute => {
			const attribute = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
			attribute.setUsage(DynamicDrawUsage);
			return attribute;
		};
		this.#rects = create();
		this.#uvs = create();
		this.#colors = create();
		this.#glows = create();
		this.#glyphGeometry.setAttribute('iRect', this.#rects);
		this.#glyphGeometry.setAttribute('iUv', this.#uvs);
		this.#glyphGeometry.setAttribute('iColor', this.#colors);
		this.#glyphGeometry.setAttribute('iGlow', this.#glows);
		this.#instanceAttributes = [this.#rects, this.#uvs, this.#colors, this.#glows];
		this.#capacity = capacity;
	}

	get ready(): boolean {
		return this.#atlas !== null;
	}

	/**
	 * Prepares the renderer once the faces are loaded, in slices that yield
	 * to the event loop, starting in a later task than the call: the shader
	 * programs are submitted for compilation first, so that the GPU links
	 * them while the glyph atlas is built one glyph per step; the atlas is
	 * then uploaded in a task of its own with a single `initTexture` call,
	 * so that the first frame drawn with it uploads nothing. Until then
	 * frames draw no glyph. Resolves with the measured ring of the zero.
	 */
	async prepare(doc: Document, resolved: ResolvedContent): Promise<RingGeometry | null> {
		const win = doc.defaultView;
		if (win === null) {
			throw new Error('The document is not in a window.');
		}
		const signal = this.#lifetime.signal;
		const yieldToEventLoop = eventLoopYield(win);
		const performance = win.performance;
		await yieldToEventLoop();
		const atlas = await runInSlices(this.#preparationSteps(doc, resolved), {
			signal,
			yieldToEventLoop,
			now: () => performance.now(),
		});
		await yieldToEventLoop();
		signal.throwIfAborted();
		const previous = this.#texture;
		this.#texture = atlasTexture(atlas.data, atlas.width, atlas.height);
		this.#renderer.initTexture(this.#texture);
		const uniform = this.#glyphMaterial.uniforms.uAtlas;
		if (uniform !== undefined) {
			uniform.value = this.#texture;
		}
		previous.dispose();
		this.#atlas = atlas;
		return atlas.ring;
	}

	/**
	 * Submits the programs of the three materials (`compile` does not wait
	 * for the link), then builds the atlas.
	 */
	*#preparationSteps(
		doc: Document,
		resolved: ResolvedContent,
	): Generator<void, GlyphAtlas, undefined> {
		this.#renderer.compile(this.#scene, this.#camera);
		yield;
		return yield* glyphAtlasSteps(
			(width, height) => createRasterContext(doc, width, height),
			resolved,
		);
	}

	resize(width: number, height: number, pixelRatio: number, capacity: number): void {
		this.#viewport.set(Math.max(1, width), Math.max(1, height));
		this.#renderer.setPixelRatio(pixelRatio);
		this.#renderer.setSize(Math.max(1, width), Math.max(1, height), false);
		this.#ensureCapacity(capacity);
		for (const material of [this.#glyphMaterial, this.#tunnelMaterial, this.#bloomMaterial]) {
			const uniform = material.uniforms.uPixelRatio;
			if (uniform !== undefined) {
				uniform.value = pixelRatio;
			}
		}
	}

	#entry(atlas: GlyphAtlas, kind: number, glyph: number): AtlasEntry | undefined {
		switch (kind) {
			case KIND_RAIN:
				return atlas.rain[glyph];
			case KIND_TERMINAL:
				return atlas.terminal[glyph];
			case KIND_TRACE:
				return atlas.trace[glyph];
			case KIND_SOLID:
				return atlas.solid;
			default:
				return undefined;
		}
	}

	render(list: DisplayList): void {
		const atlas = this.#atlas;
		const count = atlas === null ? 0 : Math.min(list.count, this.#capacity);
		const rects = this.#rects.array;
		const uvs = this.#uvs.array;
		const colors = this.#colors.array;
		const glows = this.#glows.array;
		let written = 0;
		for (let index = 0; index < count; index += 1) {
			const kind = list.kind[index] ?? KIND_RAIN;
			const entry = atlas === null ? undefined : this.#entry(atlas, kind, list.glyph[index] ?? 0);
			if (entry === undefined || atlas === null) {
				continue;
			}
			const offset = written * 4;
			const source = index * COLOR_STRIDE;
			const width = list.w[index] ?? 0;
			const height = list.h[index] ?? 0;
			const scale = kind === KIND_SOLID ? atlas.solidCellPerUnit : entry.cellPerEm;
			rects[offset] = list.x[index] ?? 0;
			rects[offset + 1] = list.y[index] ?? 0;
			rects[offset + 2] = width * scale;
			rects[offset + 3] = height * scale;
			uvs[offset] = entry.u0;
			uvs[offset + 1] = entry.v0;
			uvs[offset + 2] = entry.u1;
			uvs[offset + 3] = entry.v1;
			for (let channel = 0; channel < 4; channel += 1) {
				colors[offset + channel] = list.color[source + channel] ?? 0;
				glows[offset + channel] = list.glow[source + channel] ?? 0;
			}
			written += 1;
		}
		for (const attribute of this.#instanceAttributes) {
			attribute.clearUpdateRanges();
			attribute.addUpdateRange(0, written * 4);
			attribute.needsUpdate = true;
		}
		this.#glyphGeometry.instanceCount = written;
		this.#glyphs.visible = written > 0;

		const glyphUniforms = this.#glyphMaterial.uniforms;
		setUniform(glyphUniforms, 'uGrille', list.grille.amount);
		setUniform(glyphUniforms, 'uTriadPx', Math.max(list.grille.triadPx, 1e-3));
		setUniform(glyphUniforms, 'uGrilleOrigin', list.grille.originX);
		setUniform(glyphUniforms, 'uFringePx', list.grille.fringePx);

		const tunnel = list.tunnel;
		this.#tunnel.visible = tunnel !== null && tunnel.brightness > 0;
		if (tunnel !== null) {
			const uniforms = this.#tunnelMaterial.uniforms;
			setVector(uniforms, 'uCenter', tunnel.centerX, tunnel.centerY);
			setVector(uniforms, 'uHole', tunnel.holeHalfWidth, tunnel.holeHalfHeight);
			setUniform(uniforms, 'uBrightness', tunnel.brightness);
			setUniform(uniforms, 'uOpen', tunnel.openRadius);
			setUniform(uniforms, 'uTravel', tunnel.travel);
		}

		const bloom = list.bloom;
		this.#bloom.visible = bloom !== null && bloom.intensity > 0;
		if (bloom !== null) {
			const uniforms = this.#bloomMaterial.uniforms;
			setVector(uniforms, 'uCenter', bloom.x * this.#viewport.x, bloom.y * this.#viewport.y);
			setUniform(uniforms, 'uRadius', bloom.radius);
			setUniform(uniforms, 'uStreak', bloom.streak);
			setUniform(uniforms, 'uIntensity', bloom.intensity);
		}

		this.#renderer.render(this.#scene, this.#camera);
	}

	dispose(): void {
		this.#lifetime.abort();
		this.#atlas = null;
		this.#scene.clear();
		this.#glyphGeometry.dispose();
		this.#fullscreen.dispose();
		this.#glyphMaterial.dispose();
		this.#tunnelMaterial.dispose();
		this.#bloomMaterial.dispose();
		this.#texture.dispose();
		this.#renderer.renderLists.dispose();
		this.#renderer.dispose();
		/*
		 * `dispose()` frees the resources but keeps the context until the canvas
		 * is garbage collected, and browsers cap the live contexts of a page
		 * (16 in Chromium, which then loses the oldest). Losing the context
		 * here frees it at once, so that every play can create its own.
		 */
		if (!this.#renderer.getContext().isContextLost()) {
			this.#renderer.forceContextLoss();
		}
	}
}

type Uniforms = RawShaderMaterial['uniforms'];

function setUniform(uniforms: Uniforms, name: string, value: number): void {
	const uniform = uniforms[name];
	if (uniform !== undefined) {
		uniform.value = value;
	}
}

function setVector(uniforms: Uniforms, name: string, x: number, y: number): void {
	const uniform = uniforms[name];
	if (uniform !== undefined && uniform.value instanceof Vector2) {
		uniform.value.set(x, y);
	}
}
