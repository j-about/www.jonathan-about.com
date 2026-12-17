# Accessibility

The website targets WCAG 2.2 level AA. This page lists how the website meets it, what the automated
tests check, and the manual checks with screen readers that the automated tests cannot replace.

## Design

- **Structure.** Every page has `lang="en"`, one `<h1>`, headings in order, and the landmarks
  `main` (prompt line, output, menu), `nav` (the menu) and `contentinfo` (the console: command line
  and status bar). The 503 page, and the 500 page when the content cannot be read either, have no
  menu and no command line: their landmarks are `main` and `contentinfo`, which holds the status bar
  with its sound toggle. The first focusable element is the skip link to the main area.
- **Colour.** Text is phosphor green `#79fdad` on black (16.5:1); secondary text and disabled
  controls are `#3eb15d` (7.7:1); a focused or hovered link or button (menu, status bar, links of
  the output, buttons of the log, completions, gate) is black on `#79fdad` (16.5:1), the current
  page of the menu black on `#3eb15d` (7.7:1). Headings `h3` to `h6`, strong text, code and the
  commands that `help` lists are `#b2f7d9` (17.2:1). Focus also has a 2 px `#b2f7d9` outline, which
  is all a focused command field or output block shows. Meaning never relies on colour alone: the
  current page has `aria-current="page"`, and disabled buttons have `aria-disabled` and a line
  through their label.
- **CRT texture.** A fixed layer between the black background and the text (`body::before` in
  `app/app.css`) darkens the background with its scanlines and vignette and lightens it with its
  phosphor glow, most at the centre of the window. Its lightest pixel, measured in screenshots of
  the pages of the menu and the 404 page at 1280x800, 390x844 and 320x568, is `rgb(6 16 9)` in
  Chromium and `rgb(6 16 8)` in Firefox and WebKit. Against `rgb(6 16 9)`, text is 15.16:1,
  secondary text 7.04:1 and `#b2f7d9` 15.84:1; the controls drawn black on a colour have their own
  background and keep their ratios. With `prefers-contrast: more` or forced colours, the texture
  and the glow around text are off.
- **Screens.** The blocks of the screens not shown are visually hidden but stay in the accessibility
  tree, so a screen reader reads the whole page in order. Moving focus to a link or button of
  another screen (Tab, a screen reader's focus) shows that screen. A screen change asked for with
  the status bar's previous and next buttons, Page Up, Page Down, the arrows, or a command that
  opens the page shown is announced ("Screen 2 of 5") in a polite live region; the status bar's
  previous and next buttons keep focus at the first and last screen (`aria-disabled`, not
  `disabled`). The other screen changes are not announced: the focused element tells a screen shown
  because focus moved into it, the log tells the output of a command, and a page split again after a
  resize or a zoom keeps showing the focused block. Focus never stays on a hidden block: when a
  screen change hides the focused element (a command run from a button of the log, a resize or a
  zoom, fonts or styles that split the page again, Page Down from a link), focus moves to the first
  block of the screen shown, so that Tab goes on from there (`app/lib/focus.ts`). A link of the
  contents of `/legal`, also the one the address already names, moves focus to its section, on its
  screen, where the browser would leave it on the document. When the page scrolls instead, a split
  for a resize, a zoom, fonts, styles or a command's output keeps the focused element on the display
  if it was there before, in the output or outside it (the skip link, a link of the menu, the
  command line, a button of the status bar), moved just enough to be inside the window; a page that
  leaves its screens first starts at the block that its screen was shown for, as Back from the
  back/forward cache does (below). A link of the contents focuses its section scrolled into view. A
  fragment typed in the address bar does as such a link: its section is shown, at the top of the
  window when the page scrolls, and takes focus. So does the address shown, typed again with its
  fragment, except where WebKit loads the page again, which then starts at the section as a page
  loaded at a fragment does (below), and in Firefox before version 147, which tells the page
  nothing: the section then does not take focus, and focus stays on the document, where Firefox
  moves it; a page split into screens keeps the screen it shows, and on a page that scrolls, Firefox
  itself scrolls the section to the top of the window. A fragment that names nothing in the output,
  such as the skip link's, which names the main area, leaves focus where the browser puts it, on the
  main area for the skip link; focus the visitor cannot see then moves as after Back and Forward.
  Back and Forward within a page show the screen of the entry or return to its place, and focus that
  is then on the document, on a hidden screen or off the display, in the output or outside it (the
  command line or a link of the menu below the window), moves to the section of the address if it is
  on the display, otherwise to the first block on the display; focus the visitor can see, such as
  the command line while it is on the display, stays where it is. A reload, or Back to the page from
  another site, loads it again: a page that scrolls returns to where it was, or, when it was split
  into screens as it was left, to the section of its address or to its top. Where the browser has
  kept the page in its back/forward cache instead, Back shows it as it was left, on the same screen
  or at the same place; when the window was resized meanwhile, the page is split again as after any
  resize, and a page left on one of its screens that now scrolls starts at the block that screen was
  shown for: the focused element of the output, or else the section of its address, the first block
  of the screen it opened at or moved to, or the last block of a command's output, then moves just
  enough to bring focus that was on the display, in the output or outside it (a link of the menu,
  the command line), inside the window. At an address with a fragment, browsers can clear focus as
  they scroll to its target, Chromium and WebKit once the page has been parsed and Firefox as late
  as the end of its loading: the website gives focus back, without scrolling, to the element that
  had it, where Tab or a click before then had moved it, when that element still takes focus and is
  on the display once the page shows the section; otherwise (the skip link, at the top of a page
  that scrolls to the section, or a block that had focus only until it lost it) focus moves to the
  section if it is on the display, and else to the first block on the display. A click away from any
  control leaves focus on the page. Until the page is first split, the output scrolls on its own,
  and Firefox lets Tab focus it; once the page is split or scrolls, the output no longer does, and
  focus on it moves to the section of the address if it is on the display, and otherwise to the
  first block on the display, where the browser would leave it on the document.
- **Page changes.** Page changes in the browser announce the new title in the same live region.
  Focus moves to the main area, unless it is in the command line, or already in it and still on the
  display once the new page is shown (a menu link, which stays focused, unless the new page,
  starting at its top, leaves it below the window, as at 400 % zoom). The new page is in the
  document at once; the typing animation only reveals it.
- **Command line.** The field is labelled by `ui_command_placeholder`; completions are listed as
  buttons in a polite live region, and choosing one hands focus back to the field. The commands'
  output is a `log` that is in the page, empty, from the first render, so that each output is
  announced as it is added. A button of the log whose command empties the output (`clear`) or the
  log (the page shown, opened again) hands focus to the main area. Every command is also a link or
  button (the menu, the status bar, the `[ help ]` button after the field, labelled `ui_help`, and
  the commands that `help` lists, suggestions), so typing is never required.
- **Gate.** The gate is a region named after the site, its connect button has focus from the
  first frame of the gate, at every address, with or without a fragment (the website's script
  gives it focus in that frame; at an address with a fragment, Chromium, Firefox and WebKit may
  clear focus as the page loads, Chromium as late as the frame after it has loaded: the script then
  gives it back once it has loaded and again just after that frame, to connect or to the control
  that Tab or a click before then moved it to), with visible focus and without scrolling the
  page, unless Tab or a click has moved focus before that frame (a key that moves no focus, such
  as Shift, has not, nor a Tab before the gate is parsed, which finds nothing to focus), and
  `Skip intro` and the sound toggle are reachable with Tab and visible from the first frame to the
  last; Enter connects and Escape skips. The page underneath is hidden (`visibility: hidden`) while
  the gate shows, from the start, before the stylesheet has loaded too, so it never shows through
  and focus cannot reach it: a Tab before the gate's first frame moves focus to the connect button.
  Before the website's script has started, the gate already answers: its buttons, Enter and Escape
  act as soon as it shows, the last action taken meanwhile (and the last choice of the sound toggle)
  applying once the script runs, and an Enter that connects never also presses `Skip intro`. When
  the website's script cannot start (it fails to load or to run, or has not started 3 s after the
  page has loaded), the connect button, `Skip intro`, Enter and Escape, and an action taken before,
  show the page as it is without JavaScript (not split into screens, it scrolls as a document, from
  the target of the address's fragment), with no intro and no sound, and move focus to the main
  area, as a skip does; the title is not announced then, and the sound toggle does nothing.
  Connecting moves focus to `Skip intro`, which stays focused, visible and above the intro until its
  end. The stage and what the intro draws in it are `aria-hidden`, and its phases are not announced;
  the page is `inert` while the intro plays, including the last phase, when it shows through the
  fading light. When the intro ends or is skipped, focus moves to the main area and the page title
  is announced, once; a page opened meanwhile (browser Back during a replay) is announced then, not
  before. A key held down acts once: the repeats of a held Enter or Space activate nothing while the
  gate or the intro shows, so holding Enter on connect or on `replay` plays the intro without
  pressing `Skip intro`, which has focus by then.
- **Without the website's script.** When the website's script cannot start (it fails to load or to
  run, or has not started 3 s after the page has loaded), a page without the gate is laid out as
  without JavaScript: it is not split into screens and scrolls as a document, with Page Down and the
  other keys of the browser, from its top or from the target of the address's fragment, and the
  output never scrolls on its own, so the keyboard and screen readers reach all of it. Focus stays
  where it was while the visitor can see it: focus on the output, which no longer scrolls, and focus
  that the new layout or its scroll to the target of the fragment (or to the block that was at the
  top of the output) takes off the display move to that section (or block) if it is on the display,
  and otherwise to the first block on the display, where the browser would leave it on the document
  or out of sight. A project's ASCII logo that user styles widen scrolls sideways in its box rather
  than clip, as without JavaScript. The box is the image named after the project; there it is a Tab
  stop in every browser, and the arrow keys scroll it, while the art, hidden from assistive
  technologies, never takes focus. Where the website's script runs, it fits the logo to its screen
  and keeps the box a Tab stop only while it scrolls.
- **Motion and sound.** With `prefers-reduced-motion: reduce`, page changes show at once, the gate's
  cursor does not blink and the intro runs its reduced form. The cursor otherwise blinks seven times
  (under five seconds). Nothing plays before the first click, tap or key press; the hum then plays
  until the sound toggle, present on the gate and in the status bar of every page (the 503 and 500
  pages included), turns it off. After a reload, the hum resumes on the first click, tap or key
  press: a tap or a pen press unlocks audio as it is released, when browsers count it as an
  activation. Connecting and skipping count as that first interaction, also when made before the
  website's script has started, except Escape: browsers do not let a page start audio on it, so
  after an Escape that is the first interaction the hum starts with the next click, tap or key press
  that the browser counts as an activation (not Escape, nor, in Chrome and Firefox, a modifier key
  pressed alone). In Safari (WebKit), a connect or skip made before the website's script has started
  and applied more than 5 s later plays no sound until the next such click, tap or key press
  ([`sound.md`](./sound.md#autoplay)).
- **Zoom, reflow and text spacing.** Nothing scrolls horizontally at 320 CSS pixels, also under user
  text spacing beside a classic scroll bar, which takes its width from the page where it scrolls as
  a document: text breaks where its line ends, addresses included. The page is split again whenever
  its layout changes (zoom, window size, fonts, user styles such as text-spacing overrides applied
  after load), so that no screen overflows. When a block cannot fit on a screen (200 % zoom and more
  on small windows, user text spacing), the page stops splitting and scrolls vertically, so content
  is never clipped. A project's ASCII logo shrinks to the width and the height of its screen, down
  to half the text size, and stays whole under user letter, word and line spacing. The command field
  is at least as wide as its placeholder, which is at most 24 characters: when the row is too
  narrow, the `[ help ]` button moves to the next line, and the field to a line of its own if the
  prompt leaves it too little room. Button labels stay on one line within the maximum lengths of the
  content model, the gate's connect label beside its cursor included
  ([`content-model.md`](./content-model.md)), and wrap inside their button where user spacing makes
  them wider than their row. The still version of the intro (reduced motion) sets the name on one
  line; under user text spacing that line wraps between words, and inside a word wider than the
  screen between letters, so no letter leaves the screen.
- **Targets.** Every link and button is at least 24 px wide and high, and 44 px on touch screens
  (`pointer: coarse`), also under WCAG text spacing: the links of the terminal, those of running
  text and the skip link included, and the buttons of the log are boxes padded to that height, and
  the other buttons get it from their line height, or from their padding when user styles set a
  smaller line height. The command field is at least 24 px high, 44 px on touch screens, and its
  text at least 16 px.
- **Consent banner.** Cookiebot's banner (shown only when tracking IDs are configured) keeps its own
  markup and keyboard behaviour; the stylesheet only restyles it.

## Automated checks

- **axe-core** (`@axe-core/playwright`, `e2e/accessibility.spec.ts`): WCAG 2.0, 2.1 and 2.2 A and AA
  rules and axe's best practices on every page, the 404 page, a second screen, the command
  transcript, the gate and the playing intro, in Chromium, Firefox and WebKit on desktop and phone;
  the 503 page at 1280x800 and 390x844 (`e2e/stack/directus-down.spec.ts`); `/skills`, `/legal` at a
  fragment, the 404 page, a document rendered with the gate and a project page at 320x568 under WCAG
  text spacing, its ASCII logo scrolling in its box, laid out without the website's script, which
  cannot start (`e2e/start.spec.ts`). No violation is allowed.
- **Keyboard** (`e2e/terminal.spec.ts`, `e2e/gate.spec.ts`, `e2e/start.spec.ts`,
  `e2e/intro.spec.ts`, `e2e/screens.spec.ts`, `e2e/focus.spec.ts`, `e2e/command-line.spec.ts`,
  `e2e/sound.spec.ts`, `e2e/back-forward-cache.spec.ts`): Tab order (skip link, output, menu,
  command line, status bar), the skip link, the menu (focus kept on the link followed, or moved to
  the main area when the new page leaves it below the window), the status bar buttons with Enter and
  Space, screens with Page Up, Page Down and the arrows, focus showing another screen, focus kept on
  the screen shown after a button of the log, a resize, a zoom, text spacing and Page Down, focus on
  the main area after the log's `clear`, the focused link on the display when zooming up to 400 %,
  also a link of the menu, the help button and the command field from the last screen of `/` and of
  `/legal`, a link of the menu that focus comes back to before the split, and the command
  field after the output of a command on a page that scrolls, the command line (Tab
  completion and its candidates, history, the log present before the first command), the sound
  toggle, the gate (Tab, Enter, Escape, Space, and its buttons and keys before the website's script
  has started, Enter or Space on connect never pressing `Skip intro`; the page under it hidden from
  its first frame, also where Firefox shows that frame before the stylesheet has loaded; connect
  focused with visible focus from that frame, at `/` and at a fragment of `/legal`, with nothing
  held, with the stylesheet loading last and with the body held, and before the website's script has
  started, the page not scrolled; in Chromium and WebKit, before that frame, a Tab moving focus to
  connect, at `/` and at a fragment of `/legal`, and at `/` Tab, Tab to `Skip intro`, Shift+Tab to
  the sound toggle and a click away from the controls leaving focus on the page, as Tab, Shift+Tab
  and that click do at the fragment, the stylesheet loading last, focus staying there once the page
  has loaded, no `tabindex` left behind (Firefox handles a key or a click only once it has laid the
  page out, and runs that frame right after); a Tab pressed before the gate is parsed, which finds
  nothing to focus, at `/` and at a fragment of `/legal`, leaving connect focused once the page has
  loaded; its buttons, Enter and Escape showing the page, focused on its main area, scrolling with
  Page Down and at the target of the address's fragment, when the website's script cannot start), a
  page without the gate whose script cannot start (Page Down from the main area scrolling the
  document, from its top or from the target of the address's fragment, focus left where it was, and
  focus that Tab moved before then kept on the display, the next Tab going on from there; Tab
  reaching the box of a project's ASCII logo that scrolls, the arrow keys scrolling it, and never
  stopping on its art, also without JavaScript; no Tab stop on a logo that does not scroll), the
  links of the contents of `/legal` (focus on their section at 1280x800, at 320x568 and when the
  page scrolls, also for the link the address names and for one link after another, nothing
  announced; focus on the display after Back and Forward, also to the entry of a fragment typed in
  the address bar, between it and the entry of a link before it, each returned to its place, and
  Back from another page when the page scrolls, on the section of the entry's fragment or the first
  block shown when the page is split; focus off the display on a link of the menu moved by Back to
  the section of the entry when the page scrolls, and Back to the entry of a fragment typed again in
  the address bar returned to its place; fragments typed in the address bar one after another, their
  section shown and focused on the display, the next Tab going on from there, and focus on the
  display after Back; focus the visitor can see (the command line, a link of the menu) left where it
  is by Forward to the entry of a typed fragment when the page is split, where the browser leaves it
  there; the address shown typed again with its fragment, after Page Up when the page is split and
  after focus has moved further down when it scrolls, its section shown, at the top of the window
  when the page scrolls, and focused, with an entry added by Chromium and none by Firefox, and
  WebKit loading the page again; a fragment typed that names nothing in the output, then typed
  again, focus kept on the display; the skip link, pressed once and again, focusing the main area on
  the display at 1280x800, at 320x568 and when the page scrolls, the screen of the address kept, no
  entry added by the second press, and focus on the display after Back; a reload, and Back from
  another document, returning a page that scrolls to its place, also at a typed fragment, and to the
  section of a fragment's entry left while the page was split; Back after a link of the menu to an
  entry split as the document was loaded into it, or by a resize at the top of the page, starting at
  its section or at its top; Back from another document with the back/forward cache (desktop
  Chromium) to `/legal` left split on a later screen, at a fragment or not, shown as it was left,
  and, the window resized meanwhile to a size where it scrolls, starting at the block of the screen
  it showed, and, left on its last screen or scrolling with focus on a link of the menu, keeping
  that link on the display; focus kept on the display once the page has loaded, where Tab moved it
  before or on the section when the page scrolls away from it, also when the page is laid out before
  it has loaded (after three Tabs when it is split), and once the page is split or scrolls, the
  output itself included where Firefox lets Tab focus it before then), the gate at a fragment of
  `/legal` (connect focused once the page has loaded after a key that moves no focus pressed before
  its first frame, in Chromium and WebKit, the page not scrolled; focus kept, once the page has
  loaded, where Tab, a key that moves no focus or a click on a control left it before, and on the
  page after a click on the gate away from its controls; a click on connect before then playing the
  intro with focus on `Skip intro`; Escape, or Enter then Escape, showing the section with focus on
  the main area), sound (the hum running after `Skip intro` or Escape, before and after the
  website's script has started), and the intro and `replay` (focus on `Skip intro`, at least 24 px,
  44 px on touch screens, and on top; Escape at any moment; a held Enter that does not press
  `Skip intro`; focus on the main area and the title announced once at the end, also after a page
  change under the intro).
- **Layout** (`e2e/screens.spec.ts`): every page at 320x568, 390x844, 768x1024, 1280x800, 1920x1080
  and 1280x800 at 200 % zoom without clipped blocks; every page with WCAG text spacing applied after
  load at the same six sizes, split again or scrolling, without clipped blocks; the output of
  commands on screens that fit; every screen of every page at 320x568, with and without text
  spacing, ending at the bottom of the output area or above it, to the fraction of a pixel, with Tab
  reaching neither the output nor a logo, whose drawing stays within its box; an ASCII logo of
  `SMALLEST_VIEWPORT_COLUMNS` columns drawn at the text size at 320x568, and one column more drawn
  smaller; a project page at 320x568 that fits its screens without layout shift in Chromium, which
  reports it, its logo whole with text spacing (on its screen with a mouse; on a page that scrolls
  on the touch screens, whose 44 px targets leave the output too little room), and its logo
  scrolling whole in its box, the art never clipped, when the website's script cannot start and
  without JavaScript (`e2e/start.spec.ts`); the command field as wide as its placeholder and the
  `[ help ]` button inside the window at the six sizes, with and without text spacing.
  `e2e/command-line.spec.ts` sets the longest placeholder Directus accepts (24 characters; it
  refuses 25) and checks the same at 320x568. `e2e/intro.spec.ts` plays the still version of the
  intro at 320x568 and finds every letter of the name inside the window, in reading order: on one
  line, and with WCAG text spacing wrapped. `e2e/labels.spec.ts` sets the longest labels Directus
  accepts, the gate's connect label (30 characters; it refuses 31), those of the menu, the
  `[ help ]` button, the status bar, its cookie settings button included (shown with fake tracking
  IDs, Cookiebot and Google Tag Manager stubbed), and the gate's controls, and checks at 320x568,
  with and without text spacing, each label whole inside its button and the window, on one line
  without text spacing, the connect button's focus outline and the cursor inside the window, the
  cursor at its width, and nothing scrolling sideways. `e2e/reflow.spec.ts` loads every page and the
  404 page at 320x568 under WCAG text spacing, laid out by the website's script, laid out without it
  when it cannot start, and without JavaScript, with classic scroll bars in desktop Chromium, and
  checks that neither the page nor the output scrolls sideways and that no box passes the edges of
  the main area or of the console. It also draws an ASCII logo of `SMALLEST_VIEWPORT_COLUMNS`
  columns at 320x568 within its box, between the gutters: at the text size on a page split into
  screens, which shows no scroll bar, and whole, without scrolling in its box, on a page laid out as
  a document when the website's script cannot start, smaller beside a classic scroll bar.
- **Targets** (`e2e/targets.spec.ts`): every link, button and field of every screen of every page
  and of the 404 page, and of the log after `help`, an unknown command, `ls` and a completion, at
  least 24 px wide and high with a mouse at 320x568 and 1280x800, and 44 px on the touch screens of
  the phone projects; on the shown screen of every page under WCAG text spacing, whose line height
  is smaller than that of the buttons, at 320x568 and on the touch screens.
- **Focus and state** (`e2e/accessibility.spec.ts`): a link of the output and a button of the log,
  focused with Tab, match `:focus-visible` and are black on `#79fdad` with the 2 px solid `#b2f7d9`
  outline; a disabled status bar button is struck through and an enabled one is not.
- **Contrast on the CRT texture** (`e2e/accessibility.spec.ts`): with the page made transparent, the
  lightest pixel of a screenshot at 1280x800, 390x844 and 320x568, in Chromium, Firefox and WebKit
  on desktop and phone, leaves the three text colours, read from the stylesheet, at 7:1 or more.
- **Pages without content** (`e2e/stack/directus-down.spec.ts`): the 503 page has `main` and
  `contentinfo` but no menu, and its status bar's sound toggle, present before any interaction,
  suspends the hum that the first key press starts.
- **Lighthouse**: accessibility score 100 on every page and on the gate
  ([`measurements.md`](./measurements.md#lighthouse)).

## Manual checklist

Run before a release that changes the interface, with the seed content or production content, on:

- NVDA (latest) with Firefox and with Chrome, on Windows;
- VoiceOver with Safari on macOS;
- VoiceOver with Safari on iOS.

The last section, the intro's frame rate, needs a laptop rather than a screen reader. Record the
date, versions and any failure in the pull request.

### Gate (new browser session)

- [ ] On load, the reader announces the connect button `Click to connect` (or the label in
      `ui_gate_connect`), inside a region named after the site.
- [ ] Tab reaches `Skip intro`, then the sound toggle, announced as a toggle button, pressed.
- [ ] Space on the sound toggle announces it not pressed; Enter on `Skip intro`, or Escape anywhere,
      removes the gate; the page title is announced and the reading position is at the main area.
- [ ] Enter on connect plays the intro and moves focus to `Skip intro`, announced as a button;
      nothing of the intro is read, and neither Tab nor the reader's browse mode reaches the page
      until it ends.
- [ ] Escape, or Enter on `Skip intro`, ends the intro at once; at its end (about 60 s, 3 s with
      reduced motion) the page title is announced once and the reading position is at the main
      area.
- [ ] In a new browser session, holding Enter on connect for a second or more plays the intro; the
      key's repeats do not end it.
- [ ] Reloading the page or opening another page of the site in the same session shows no gate.
- [ ] In a new browser session, opening `/legal#terms-of-use` announces the connect button; Escape
      shows the page at the Terms of use section, and the reading position is at the main area.
- [ ] With the request for `/assets/entry.client-<hash>.js` blocked in the browser's developer tools
      (Network panel), Escape, or Enter on connect or on `Skip intro`, shows the page and the
      reading position is at the main area; Page Down scrolls the page, an address with a fragment
      (`/legal#terms-of-use`) shows its section, and reloading the page shows no gate.
- [ ] iOS: the gate's controls are reachable by swiping and activated by double tap.

### Replay

- [ ] `replay` in the status bar, and the `replay` command, play the intro over the current page,
      with its sound; focus moves to `Skip intro`.
- [ ] Escape or `Skip intro` ends it; the same page's title is announced and the reading position
      is at the main area.
- [ ] After a few pages opened from the menu, `replay` plays over the last one, and the hum goes on
      after it.
- [ ] Holding Enter on `replay` (status bar or command) plays the intro; the key's repeats do not
      end it.
- [ ] The browser's Back while the replayed intro plays announces nothing; when the intro ends, the
      title of the page now shown is announced once.

### Page

- [ ] The first Tab (or the first item read) is the skip link; activating it moves to the main
      area.
- [ ] Reading the page from the top (NVDA browse mode, VoiceOver read all) reads the prompt line,
      then the whole output in order, including the parts on other screens, then the menu, the
      command line and the status bar.
- [ ] The heading list (NVDA `Insert+F7`, VoiceOver rotor) has one level 1 heading and the section
      headings; the landmark list has main, navigation and content information.
- [ ] Moving by link or button (NVDA `K` and `B`, the rotor) to an item of another screen shows that
      screen on the display.
- [ ] VoiceOver on iOS: swiping onto text of another screen reads it; note whether the display
      follows (only focusable items change the screen).
- [ ] In a session that has seen the intro, with the request for `/assets/entry.client-<hash>.js`
      blocked in the browser's developer tools (Network panel), reload the page: the output does not
      scroll on its own, the page scrolls as a document and Page Down scrolls it, Tab reaches every
      link of the output, reading from the top reads the whole page, the reading position does not
      move, and an address with a fragment (`/legal#terms-of-use`) opens at its section.

### Screens and status bar

- [ ] On a page with several screens, `next` announces `Screen 2 of n` (or the text of
      `ui_screen_announcement`); on the last screen `next` is announced as dimmed or unavailable,
      is struck through on the display, and does nothing; `previous` likewise on the first.
- [ ] With NVDA in focus mode, or VoiceOver with focus outside the command line, Page Down and Page
      Up change screens and announce them.
- [ ] The sound toggle announces its state, and the state changes on Space or Enter.

### Page changes

- [ ] Activating a menu link announces the new page title; focus stays on the menu link, marked as
      current page, or moves to the main area when the new page leaves the menu below the window
      (400 % zoom).
- [ ] Activating `legal` in the status bar announces the new title and moves the reading position
      to the main area.

### Command line

- [ ] The field is announced as an edit field named `type a command, or help` (or the label in
      `ui_command_placeholder`).
- [ ] Typing `help` and Enter: the output is announced (log) and the field keeps focus, empty.
- [ ] Activating the `[ help ]` button after the field (or the label in `ui_help`): the same output
      is announced; each command it lists is announced as a link (`cd`, `whoami`, `contact`,
      `legal`) or a button (the others).
- [ ] Typing `foo` and Enter: `foo: command not found`, `Did you mean:` and a `help` button are
      announced.
- [ ] Typing `c` and Tab: the candidates are announced; each is a button that completes the command
      and returns focus to the field.
- [ ] Typing `hepl` and Enter: `hepl: command not found`, `Did you mean:` and a `help` button are
      announced and reachable.
- [ ] Up and Down recall the previous commands.
- [ ] On a phone, typing `skils` and Enter, then activating the `ls` suggestion: the output of `ls`
      shows on a new screen, focus moves to the first block of that screen, and Tab goes on from
      there.
- [ ] Typing `cler` and Enter, then activating the `clear` suggestion: the output is cleared, the
      reading position moves to the main area, and Tab goes on to the menu.
- [ ] iOS: the on-screen keyboard shows a Go key; the page does not zoom into the field.

### Consent (with tracking IDs configured)

- [ ] The Cookiebot banner is announced, reachable with the keyboard and the reader, and every
      choice can be made without a mouse.
- [ ] `cookie settings` in the status bar reopens the banner, with focus in it.
- [ ] The privacy policy's Cookies section points to the banner's Details tab, which lists the
      cookies.

### Error pages

- [ ] An unknown path reads `<path>: command not found`, then the suggestions as links.
- [ ] With Directus stopped and an empty cache, the 503 page reads its heading and the terminal,
      and its status bar has the sound toggle, which stops the hum.

### Display settings

- [ ] Browser zoom at 200 % and 400 %: nothing is clipped, no horizontal scrolling at 320 CSS
      pixels; the page scrolls when a block does not fit. Zooming with focus on a link of the output
      or of the menu, or on the command line, keeps the focused element, or the first block of its
      screen, on the display.
- [ ] A text-spacing bookmarklet (line height 1.5, paragraph spacing 2, letter spacing 0.12 and word
      spacing 0.16 times the font size) applied after load: the page is split again, nothing is
      clipped, a project's ASCII logo stays whole, the command field shows its whole placeholder,
      and focus stays on the display.
- [ ] With the request for the client entry blocked as in the Page section, the same bookmarklet on
      a project page at 320 CSS pixels: the ASCII logo scrolls sideways in its box, Tab stops on the
      box (Chrome, Firefox, and Safari with "Press Tab to highlight each item on a webpage" on), the
      arrow keys scroll it, and the reader announces it as an image named after the project, never
      as its characters.
- [ ] Windows high contrast (forced colours): text, focus and buttons stay visible.
- [ ] Reduced motion (operating system setting): page changes are instant, the gate's cursor does
      not blink.

### Intro frame rate on a mid-range laptop

Run before a release that changes the intro (`packages/intro`) or its settings, on a mid-range
laptop (integrated graphics, the display at its usual refresh rate of 60 Hz or more, on mains
power) with the latest Chrome, the operating system's reduced motion off.

- [ ] In a new private window, open the website with `?fps` added to the address (for example
      `https://www.jonathan-about.com/?fps`) and choose `Click to connect`. The intro shows its
      frame rate at the top right, `<n> fps · webgl`, refreshed twice a second. Pass: the overlay
      says `webgl` and reads 55 fps or more from the digital rain to the moment the terminal shows,
      through the cycling digits and their cuts and the dive into the last digit; the readings of
      the first second, while the glyphs are prepared, do not count. Record the laptop, its
      graphics, the browser version and the lowest reading with what was on screen then.
- [ ] Still on that page, with `?fps` in the address, choose `replay` in the status bar: the same
      result.
