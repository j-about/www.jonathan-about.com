/**
 * GLSL ES 3.00 sources of the WebGL renderer. Positions are CSS pixels
 * with y pointing down; colours are sRGB and blend additively over black.
 */

/** Distance-field value of the glyph edge (see `SDF_EDGE`). */
const EDGE = '0.75';

export const glyphVertexShader = /* glsl */ `
precision highp float;

uniform vec2 uViewport;

in vec3 position;
in vec4 iRect;
in vec4 iUv;
in vec4 iColor;
in vec4 iGlow;

out vec2 vUv;
out vec4 vColor;
out vec4 vGlow;

void main() {
	vec2 pixel = iRect.xy + (position.xy - 0.5) * iRect.zw;
	gl_Position = vec4(pixel.x / uViewport.x * 2.0 - 1.0, 1.0 - pixel.y / uViewport.y * 2.0, 0.0, 1.0);
	vUv = mix(iUv.xy, iUv.zw, position.xy);
	vColor = iColor;
	vGlow = iGlow;
}
`;

export const glyphFragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D uAtlas;
uniform float uPixelRatio;
uniform float uGrille;
uniform float uTriadPx;
uniform float uGrilleOrigin;
uniform float uFringePx;

in vec2 vUv;
in vec4 vColor;
in vec4 vGlow;

out vec4 outColor;

const float EDGE = ${EDGE};
/* Share of the phosphor colour in each stripe, and the gain that keeps the mean brightness. */
const float GRILLE_CHROMA = 0.15;
const float GRILLE_GAIN = 1.6;

float coverageAt(vec2 uv, float width) {
	return smoothstep(EDGE - width, EDGE + width, texture(uAtlas, uv).r);
}

/* Soft-edged stripe of a third of a triad, starting at 'start'. */
float stripe(float phase, float start) {
	float local = fract(phase - start);
	return smoothstep(0.0, 0.06, local) * (1.0 - smoothstep(0.27, 0.33, local));
}

void main() {
	float distance = texture(uAtlas, vUv).r;
	float width = max(fwidth(distance) * 0.75, 1e-4);
	float core = smoothstep(EDGE - width, EDGE + width, distance);
	vec3 coreColor = vColor.rgb * core;
	if (uFringePx > 0.0) {
		vec2 shift = dFdx(vUv) * uFringePx * uPixelRatio;
		coreColor = vColor.rgb * vec3(coverageAt(vUv - shift, width), core, coverageAt(vUv + shift, width));
	}
	float halo = vGlow.a * pow(clamp(distance / EDGE, 0.0, 1.0), 2.6) * (1.0 - core);
	vec3 color = coreColor + vGlow.rgb * halo * 0.6;
	if (uGrille > 0.0) {
		vec2 pixel = gl_FragCoord.xy / uPixelRatio;
		float phase = (pixel.x - uGrilleOrigin) / uTriadPx;
		vec3 stripes = vec3(stripe(phase, 0.0), stripe(phase, 1.0 / 3.0), stripe(phase, 2.0 / 3.0));
		/* Each stripe lights the whole colour, tinted towards its phosphor, so the hue stays green. */
		float lit = stripes.r + stripes.g + stripes.b;
		vec3 tint = mix(vec3(lit), stripes * 3.0, GRILLE_CHROMA);
		float scan = 0.78 + 0.22 * cos(pixel.y / (uTriadPx * 0.5) * 6.2831853);
		color = mix(color, color * tint * GRILLE_GAIN * scan, uGrille);
	}
	outColor = vec4(color * vColor.a, 1.0);
}
`;

/** Full-screen triangle; the fragment shaders work in CSS pixels from gl_FragCoord. */
export const fullscreenVertexShader = /* glsl */ `
precision highp float;

in vec3 position;

void main() {
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const tunnelFragmentShader = /* glsl */ `
precision highp float;

uniform vec2 uViewport;
uniform float uPixelRatio;
uniform vec2 uCenter;
uniform vec2 uHole;
uniform float uBrightness;
uniform float uOpen;
uniform float uTravel;
uniform vec3 uLow;
uniform vec3 uPeak;
uniform vec3 uCore;

out vec4 outColor;

const float STRIPES = 90.0;
const float TAU = 6.2831853;

void main() {
	vec2 pixel = vec2(gl_FragCoord.x, uViewport.y * uPixelRatio - gl_FragCoord.y) / uPixelRatio;
	vec2 offset = pixel - uCenter;
	float aspect = uHole.x / max(uHole.y, 1e-3);
	vec2 ellipse = vec2(offset.x / aspect, offset.y);
	float radius = max(length(ellipse), 1e-3);

	/* Inside the ring's hole, and outside the black far end once it opens. */
	float inside = 1.0 - smoothstep(uHole.y - 1.5, uHole.y + 1.5, radius);
	float open = uOpen > 0.0 ? smoothstep(uOpen - 2.0, uOpen + 2.0, radius) : 1.0;

	/* Depth along a tube whose wall projects to half the screen height at depth 1. */
	float depth = 0.5 * uViewport.y / radius;
	float shade = exp(-0.55 * max(depth - 1.0, 0.0));

	/* Vertical phosphor stripes of the ring, extruded along the tube. */
	float lane = ellipse.x / radius * STRIPES;
	/* Stripes narrower than a pixel blend to their mean (5/16), which avoids aliasing. */
	float resolved = clamp(1.5 - fwidth(lane) * 2.0, 0.0, 1.0);
	float stripe = mix(0.3125, pow(0.5 + 0.5 * cos(lane * TAU), 3.0), resolved);
	float lanePhase = fract(sin(floor(lane) * 12.9898) * 43758.5453) * TAU;
	float streak = 0.85 + 0.15 * sin(depth * 3.0 - uTravel * 7.5 + lanePhase);

	float wall = (0.25 + 0.75 * stripe) * streak * shade * inside * open;
	vec3 color = mix(uLow, uPeak, uBrightness * uBrightness);
	color = mix(color, uCore, stripe * uBrightness * uBrightness * uBrightness * 0.6);
	outColor = vec4(color * wall * uBrightness, 1.0);
}
`;

export const bloomFragmentShader = /* glsl */ `
precision highp float;

uniform vec2 uViewport;
uniform float uPixelRatio;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uStreak;
uniform float uIntensity;
uniform vec3 uColor;
uniform vec3 uHalo;

out vec4 outColor;

void main() {
	vec2 pixel = vec2(gl_FragCoord.x, uViewport.y * uPixelRatio - gl_FragCoord.y) / uPixelRatio;
	vec2 offset = pixel - uCenter;
	float distance = length(offset);
	float radius = max(uRadius, 0.5);
	float core = exp(-(distance * distance) / (radius * radius));
	float halo = 0.35 * exp(-distance / (radius * 2.5));
	float thickness = radius * 0.16 + 0.8;
	float streak = 0.7 * exp(-(offset.y * offset.y) / (thickness * thickness))
		* exp(-abs(offset.x) / max(uStreak * 0.35, 1.0));
	vec3 color = uColor * (core + streak) + uHalo * halo;
	outColor = vec4(color * uIntensity, 1.0);
}
`;
