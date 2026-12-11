# Sound

The intro and the terminal are accompanied by the sounds of an old CRT monitor: a power-on thump
with a degauss swell, a low mains hum, static crackle on hard cuts and during the dive, and soft
ticks while text types. Every sound is synthesised in the browser with the Web Audio API; the
repository contains no recorded sample. The engine lives in `packages/sound`
(`@jonathan-about/sound`); its contract is the `SoundEngine` interface in
`packages/sound/src/types.ts`.

## Public API

| Export                                                        | Purpose                                                                                                                     |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `createSoundEngine(options)`                                  | Creates the engine (`SoundEngine`). No `AudioContext` exists until `unlock()`.                                              |
| `SoundEngineOptions`                                          | `enabled`, `reducedMotion`, optional `audioContextFactory`, `seed`, `userActivation` and `onError`.                         |
| `SoundEngineError`, `SoundEngineErrorCode`                    | Failures reported through `onError`: `unsupported`, `context-failed`, `resume-failed`, `suspend-failed`, `playback-failed`. |
| `createBrowserAudioContext()`                                 | Default factory: `new AudioContext()`, or a `SoundEngineError('unsupported')` without Web Audio.                            |
| `readSoundPreference(storage)`                                | `"on"` or `"off"` stored under `ja:sound`; `"on"` when missing, invalid or when storage throws.                             |
| `writeSoundPreference(storage, preference)`                   | Stores the preference and never throws; returns `false` when storage is unavailable or full.                                |
| `getLocalStorage()`                                           | The page's `localStorage`, or `null` without a `window` (server rendering) or where reading it throws (blocked storage).    |
| `isSoundEnabled`, `toSoundPreference`, `parseSoundPreference` | Conversions between the stored value and the engine's `enabled` flag.                                                       |
| `createRandom(seed)`                                          | Seedable random source (Mulberry32) used for the noise textures and tick variations.                                        |
| `AudioContextLike` and related `*Like` types                  | Structural subset of Web Audio used by the engine; real contexts satisfy it, tests pass a fake.                             |
| `UserActivationLike`                                          | What the engine reads of `navigator.userActivation` (`isActive`); tests pass a fake.                                        |

`SoundEngineOptions.onError` defaults to `reportError`, which logs the error without throwing.
No public method of the engine throws, and `unlock()` never rejects.

## Integration

The website owns the toggle, the stored preference and the listeners; the engine makes each of them
a single call. One engine is created per page load and kept across client-side navigation, so the
audio context survives navigation.

```ts
import {
	createSoundEngine,
	getLocalStorage,
	isSoundEnabled,
	readSoundPreference,
	toSoundPreference,
	writeSoundPreference,
} from '@jonathan-about/sound';

const storage = getLocalStorage();
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const sound = createSoundEngine({
	enabled: isSoundEnabled(readSoundPreference(storage)),
	reducedMotion: motion.matches,
});

// Any click, tap or key press unlocks audio; the calls are idempotent and cheap. A pointer press
// unlocks it at the event that carries the browser's user activation (see "Autoplay"):
// `pointerdown` for a mouse, `pointerup` for touch and pen.
const unlock = () => void sound.unlock();
const unlockOnPress = (event: PointerEvent) => {
	if (event.pointerType === 'mouse' ? event.type === 'pointerdown' : event.type === 'pointerup') {
		unlock();
	}
};
document.addEventListener('pointerdown', unlockOnPress, { capture: true });
document.addEventListener('pointerup', unlockOnPress, { capture: true });
document.addEventListener('keydown', unlock, { capture: true });

// On a page loaded directly (no intro), or when the intro is skipped or ends:
// the hum starts as soon as the first interaction unlocks audio, unless sound is off.
sound.startHum();

// Sound toggle: a <button aria-pressed>, from the gate onwards and in the status bar.
const toggle = document.querySelector<HTMLButtonElement>('#sound-toggle');
toggle?.addEventListener('click', () => {
	sound.setEnabled(!sound.enabled);
	writeSoundPreference(storage, toSoundPreference(sound.enabled));
	toggle?.setAttribute('aria-pressed', String(sound.enabled));
});

document.addEventListener('visibilitychange', () => sound.setSuspended(document.hidden));
motion.addEventListener('change', (event) => sound.setReducedMotion(event.matches));
```

The intro engine receives the same `SoundEngine`. The click on "connect" is a first interaction:
the website's handler (`connect` in `apps/web/app/lib/experience.tsx`) calls `unlock()` and
`powerOn()`, then starts the intro, which calls `startHum()` when it starts, `crackle(durationMs)`
on each hard cut and for the dive, and `tick()` for each typed character. `replay`, in the same
module, calls `unlock()` and `powerOn()` again before it plays the intro, which makes the same
calls. Skipping (`skip`: `Skip intro` or Escape, on the gate and during the intro) calls `unlock()`
too, then `startHum()` as the page shows. A connect or skip made before the website's script has
started is recorded by the gate's inline script and replayed once the script runs, outside the
visitor's click, tap or key press: whether audio starts then is up to the browser (see "Autoplay"
below). The preference is only known in the browser: the toggle's pressed state must be rendered
after hydration (or from a value the server already knows), so that server and client markup
agree.

### Autoplay

Browsers start an `AudioContext` only once the visitor has interacted with the page, and each
decides when that is. A context created or resumed during a click, tap or key press that the browser
counts as an activation starts in all three engines. HTML's activation-triggering input events are
`keydown` (except Escape and the browser's reserved shortcuts), `mousedown`, `pointerdown` of a
mouse, `pointerup` of any other pointer, and `touchend`: a mouse press activates the page as it goes
down, a tap or a pen press once it is released. Chromium, Firefox and WebKit give a tap no
activation at its `pointerdown` (nor at `touchstart`) and give it one from its `pointerup`, before
its `click`; a touch that scrolls the page ends in `pointercancel` and activates nothing (Chromium).
Chromium already counts a pen at its `pointerdown`, and the activation lasts through its
`pointerup`. Escape never counts, nor, in Chromium and Firefox, does a modifier key pressed alone
(WebKit counts Shift alone). Outside the click, tap or key press (a connect or skip replayed once
the website's script runs), the engines differ:

| Engine   | Policy                                                                                                              | A context created or resumed after a click or key press, outside it |
| -------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Chromium | The page must have had a click or key press (sticky activation), as Chrome's autoplay policy describes.             | Starts, however late.                                               |
| Firefox  | `media.autoplay.block-webaudio` (on by default): audio contexts play once the page has had sticky activation (MDN). | Starts, however late.                                               |
| WebKit   | The context must start during a click or key press, or within the 5 s of transient activation that follow it.       | Starts within 5 s of it; later, does not start.                     |

These are the behaviours of Chromium 158.0.8127.88, Firefox 159.0 and WebKit 27.2 run by Playwright
1.65.2, measured with contexts created in a `fetch` callback 300 ms to 6 s after a click (WebKit:
started up to 4.7 s after it, not from 5.3 s) and in a module script that runs 6 s after it. The
events that carry the activation were measured with the same browsers and real input (Playwright's
mouse, touch screen and keyboard; a pen through Chromium's DevTools protocol), reading
`navigator.userActivation` in a listener of each event. Where a browser refuses to start the
context, its `resume()` stays pending (it does not reject) and the context does not run: nothing
plays, the hum included. Its state stays `suspended` in Chromium and Firefox, as their autoplay
policies describe; in WebKit it turns `interrupted` as soon as a node is connected to its output, as
the engine's master chain is when the context is created (a context with nothing connected stays
`suspended`). The website calls `unlock()` on every key press and on every press of a pointer, at
the event that carries its activation by HTML's list: `pointerdown` for a mouse, `pointerup` for
touch and pen (`apps/web/app/lib/sound.ts`). So the next click, tap or key press that counts as an
activation resumes the context, and the hum, already requested, starts then; a tap does not create
the context at its `pointerdown`, where it could not start.

The engine cannot see a refusal: it reads the page's transient activation
(`navigator.userActivation.isActive`) each time it calls `resume()`. One-shot sounds requested
while the context starts are held. A start requested with transient activation is one that every
browser allows: the sounds held for it play as soon as the context runs, however many `unlock()`
calls come meanwhile (Firefox in the Playwright image takes up to 2 s to start its first context,
and a double click on connect calls `unlock()` again within that time). A start requested without
it may have been refused, as WebKit refuses it: if another `resume()` is needed while it is still
pending, the sounds held for it are dropped rather than played late, all at once. Chromium and
Firefox allow such a start, so they drop its sounds only when a click or key press comes before the
context runs. Where the browser does not expose `navigator.userActivation`, every start counts as
requested with transient activation. So:

- Escape as the visitor's very first interaction skips the intro but starts no audio; the hum
  starts with their next click, tap or key press (other than Escape, or, in Chromium and Firefox,
  a modifier key pressed alone).
- In WebKit, a connect or skip recorded before the website's script has started, and replayed
  more than 5 s after the click, tap or key press, plays nothing (no thump, no intro sounds, no
  hum) until the next click, tap or key press other than Escape.

### Lifecycle

| Situation                                      | Behaviour                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before `unlock()`                              | No `AudioContext`. Every call is a silent no-op; `startHum()` is remembered.                                                                                                                                                                                                    |
| `unlock()` with sound on                       | Creates the context in the gesture's call stack, calls `resume()`, starts a requested hum, resolves once the context runs. A `resume()` the browser refuses stays pending; the next `unlock()` calls it again.                                                                  |
| `unlock()` with sound off                      | Records the gesture; no context is created, so no audio device is opened and no other audio on the device is interrupted.                                                                                                                                                       |
| `setEnabled(false)`                            | Output fades to silence (time constant 15 ms: −40 dB within 70 ms, no click), voices stop, the context is suspended 150 ms later.                                                                                                                                               |
| `setEnabled(true)`                             | After an unlock: creates or resumes the context, fades the output in (time constant 50 ms) and restarts the hum only if it was requested.                                                                                                                                       |
| `setSuspended(true)` (tab hidden)              | Same fade, crackle stops, the hum is kept; the context is suspended 150 ms later.                                                                                                                                                                                               |
| `setSuspended(false)`                          | Resumes the context and fades back in, if sound is on.                                                                                                                                                                                                                          |
| `setReducedMotion(true)`                       | Crackle and ticks are ignored and a running crackle fades out; the thump and the hum still play.                                                                                                                                                                                |
| One-shot sounds (`powerOn`, `crackle`, `tick`) | Play when sound is on, the tab is visible and the context runs; sounds requested while it starts are held and play as soon as it runs. Those held for a start requested without transient activation are dropped when another `resume()` is needed before it runs ("Autoplay"). |

## Signal graph

```
 hum ─────────────────┐
 power-on (thump,     │
   relay, degauss) ───┤
 crackle bursts ──────┼──► master gain ──► soft limiter ──► on/off gain ──► destination
                      │    (0 dB)          (WaveShaper:      (fades for
 ticks ──► band-pass ──► low-pass ─┘        identity to       setEnabled and
           3 kHz Q 0.8  6 kHz               −6 dBFS, ceiling  setSuspended)
                                            −1 dBFS)
```

Each voice builds its own nodes when it plays and lets them be garbage-collected when its sources
stop. Only the master chain and the tick filters live as long as the context. The same builders
(`packages/sound/src/synthesis.ts`) run on the live `AudioContext` and, in the browser tests, on
an `OfflineAudioContext`.

### Hum

| Parameter  | Value                                                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------- |
| Oscillator | One `PeriodicWave` (unnormalised) at 50 Hz with harmonics 1–6: amplitudes 1, 0.5, 0.28, 0.14, 0.07, 0.035            |
| Shimmer    | Sine at 100.4 Hz, amplitude 0.12: beats with the second harmonic at 0.4 Hz, a slow and subtle movement               |
| Spectrum   | Nothing above 300 Hz: no 15.7 kHz flyback whine, no high-pitched component                                           |
| Level      | −30 dBFS RMS (peak −24.8 dBFS); the gain is computed from the partial amplitudes (`HUM_GAIN`)                        |
| Envelope   | Attack: exponential approach, time constant 0.6 s. Release (`stopHum`): time constant 0.25 s, sources stop after 2 s |

The fundamental gives weight on headphones and large speakers; the harmonics between 100 and
300 Hz keep the hum audible on laptop and phone speakers, which reproduce little at 50 Hz.

### Power-on

| Part        | Value                                                                                                                                                                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thump       | Sine sweeping exponentially from 95 Hz to 40 Hz in 150 ms; 4 ms linear attack to −14 dBFS, then exponential decay (time constant 75 ms); 0.8 s long                                                                                                                                                               |
| Relay click | 40 ms noise click (0.2 ms attack, 4 ms decay), low-pass 1.2 kHz, peak −24 dBFS                                                                                                                                                                                                                                    |
| Degauss     | Starts 60 ms after the thump: `PeriodicWave` with 12 harmonics of amplitude 1/k^1.3, gliding from 51.5 Hz to 50 Hz in 1.2 s, low-pass 650 Hz (Q 1.1); swells linearly to −24 dBFS in 0.28 s, then decays (time constant 0.32 s); amplitude wobble by a sine LFO slowing from 9 Hz to 5 Hz, depth 0.25; 2.4 s long |

### Crackle

| Parameter | Value                                                                                                                                                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Material  | Three 1 s noise textures generated once per context and reused: hiss at 0.04 plus about 90 pops per second, each a one-sided impulse mixed with noise, decaying in 0.2–2 ms; most pops are small, a few loud; peak-normalised |
| Playback  | A looping `AudioBufferSourceNode` from a random offset, high-pass 700 Hz, low-pass 5.5 kHz                                                                                                                                    |
| Level     | Envelope peak −22 dBFS (measured burst peak −23.6 dBFS, RMS −50 dBFS: sparse)                                                                                                                                                 |
| Envelope  | 6 ms linear attack, 30 ms linear release; durations are clamped to 40 ms–20 s                                                                                                                                                 |
| Limits    | At most three bursts at once; invalid durations (NaN, ≤ 0, infinite) are ignored                                                                                                                                              |

### Ticks

| Parameter | Value                                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------- |
| Material  | Six 12 ms clicks generated once per context: noise under a 0.2 ms attack and an exponential decay of 0.5–1.1 ms         |
| Variation | Each tick picks a click, a playback rate in [0.88, 1.12) and a level of −26 dBFS ± 1.5 dB from the seeded random source |
| Filtering | Shared band-pass at 3 kHz (Q 0.8) and low-pass at 6 kHz                                                                 |
| Throttle  | A tick closer than 40 ms to the previous one is dropped: typing at 50 characters per second gives 25 ticks per second   |

### Levels and the limiter

The master chain is a master gain (0 dB), a soft limiter and the on/off gain. The limiter is a
`WaveShaperNode` with a 4097-point curve: the identity up to −6 dBFS, then
`knee + (ceiling − knee) · tanh((|x| − knee) / (ceiling − knee))` towards a −1 dBFS ceiling. Below
−6 dBFS it changes nothing, adds no latency and has no memory; above, no sample leaves it higher
than −1 dBFS (measured: a +12 dBFS sine comes out at −1.56 dBFS). Every voice, and their sum, peaks
below the knee, so the limiter only guards against unforeseen sums.

A `DynamicsCompressorNode` is not used: its detector starts from zero (as its specification
describes), so it attenuates whatever it receives during the first hundred milliseconds after it
starts. Measured in Chromium 158 with a hard-knee setting (threshold −6 dB, ratio 20): a steady sine
started 10 ms after the compressor comes out 12 dB below its steady level and needs about 130 ms to
reach it, and the thump, which is played right after the context starts, peaked at −21.7 dBFS,
7.7 dB below its −14 dBFS target. The compressor also applies an automatic makeup gain (+3.4 dB with these
settings) to everything below its threshold and delays its output by a 6 ms look-ahead.

Measured levels (offline renders through the master chain at 48 kHz, identical within 0.5 dB in
Chromium, Firefox and WebKit):

| Voice                      | Peak (dBFS) | RMS (dBFS) |
| -------------------------- | ----------- | ---------- |
| Hum (steady)               | −24.8       | −30.0      |
| Power-on (3 s)             | −14.2       | −34.5      |
| Crackle (3 s burst)        | −23.6       | −50.3      |
| Ticks (25 per second, 3 s) | −28.9       | −55.2      |
| All of them together       | −14.1       | −29.8      |

## Accessibility

- **Nothing plays before the first interaction.** No audio context exists before `unlock()`, which
  the website calls from a click or key press, or for a connect or skip that the gate recorded
  before the website's script started; the browser tests check that no context and no autoplay
  warning appear on load.
- **Audio control (WCAG 2.2 SC 1.4.2).** The sound toggle is a native `<button>` with
  `aria-pressed`, operable with a mouse, Enter and Space, and visible from the gate onwards and in
  the status bar. Switching it off silences everything within 70 ms. The choice is stored under
  `ja:sound` and restored on the next visit. The harness page (`packages/sound/harness`) shows the
  pattern.
- **No information in sound.** The sounds are decorative; nothing is conveyed only through them.
- **Reduced motion.** With `prefers-reduced-motion: reduce`, crackle and ticks, which accompany
  movement (cuts, the dive, typing), do not play; the steady thump and hum do.
- **Three flashes (SC 2.3.1).** The rule concerns light; the sound engine drives no visual change,
  so it cannot cause a flash. The intro engine is responsible for its frames.
- **Comfort.** Levels stay low (hum −30 dBFS RMS, loudest peak −14 dBFS), there is no
  high-pitched tone (hum below 300 Hz, crackle below 5.5 kHz, ticks around 3 kHz), every fade is
  click-free, and audio is suspended while the tab is hidden.

## Tests

Unit tests (Vitest, a typed fake of the Web Audio API in `packages/sound/test`):

```sh
pnpm --filter @jonathan-about/sound test
```

They cover: no context before unlock, a hum requested before unlock starting with it, no context
while sound is off, enable and disable (fade, stopped voices, suspension, hum restarted only when
requested), suspension while hidden, reduced motion muting crackle and ticks but not the thump and
the hum, noise buffers generated once and reused, the crackle envelope and voice limit, the tick
throttle and its seeded variation, error reporting, sounds requested while the context starts
(played once it runs, also after more `unlock()` calls during a start requested with transient
activation, or where the browser does not expose it; dropped when a start requested without it is
refused and the next `unlock()` resumes the context, or when sound is switched off meanwhile), the
limiter curve and the preference helpers, including storage that throws.

Browser tests (Playwright, `packages/sound/e2e`) load the harness page, click through every voice
and toggle, check that no console error or autoplay warning appears, and render voices with an
`OfflineAudioContext` through the real master chain. A Hann-windowed FFT of 2^17 samples (0.37 Hz
bins) of the steady hum finds the strongest bin at 50.17 Hz, 99.9993 % of the power within ±2 Hz of
50, 100, …, 300 Hz, about −122 dB of the power above 8 kHz and −133 dB between 15 and 16.5 kHz,
and an RMS level of −30.00 dBFS, in all three browsers.

```sh
# Host, with a local Chromium binary:
CHROMIUM_EXECUTABLE_PATH=/path/to/chromium pnpm --filter @jonathan-about/sound test:browser --project=chromium
# Chromium, Firefox and WebKit in mcr.microsoft.com/playwright:v1.65.2-noble:
pnpm --filter @jonathan-about/sound test:browser:container
```

The container script installs PulseAudio with a null sink before running the tests: the image has no
audio output, and Firefox keeps an `AudioContext` suspended when no output exists (Chromium and
WebKit fall back to a silent output on their own). `scripts/playwright-audio.sh` does this, then
runs the tests as the user of the host, so that the files they write belong to that user.

## Harness

```sh
pnpm --filter @jonathan-about/sound harness
```

serves `packages/sound/harness/index.html` at `http://127.0.0.1:4317/`: buttons trigger each voice
(power-on, hum, a 150 ms hard-cut crackle, a 6.7 s dive crackle, a tick, a line typed at 50
characters per second) and toggle sound, reduced motion and a simulated hidden tab. It also exposes
`window.soundHarness` for the browser tests.
