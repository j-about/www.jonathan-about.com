## Decisions (append to "Decisions on the review findings")

- The gate's connect label (`ui_gate_connect`) is limited to 30 characters by a field validation,
  `GATE_CONNECT_MAX_LENGTH` in `packages/shared/src/terminal.ts`: the 36 columns of a 320 px screen
  less the cursor and its gap (2) and the button's brackets (4). The row keeps its layout, cursor
  beside the button; the column stays `varchar(32)`, because a shorter column is a destructive change
  of the schema, which the container refuses.
- The intro title (`intro_settings.title_text`) is limited to 17 characters by a field validation,
  `INTRO_TITLE_MAX_CHARACTERS`: the longest title whose letters stay at 14 px or more on one line at
  320 × 568. The column stays `varchar(40)`. The profile name, which the intro sets in capitals when
  the title is empty, keeps its 60 characters, since it is also the home page's heading and the
  JSON-LD `Person`; the intro preview warns when the title it shows is longer than 17 characters. A
  typed title is shown as typed.
- The Studio warns about an ASCII logo wider than 36 columns, the width of the website's layout at
  320 px, where the page is split into screens and shows no scroll bar. Where a page scrolls as a
  document beside a classic scroll bar (without JavaScript, when the application cannot start), a
  wider logo than 34 columns is drawn smaller, whole.
- Under WCAG text spacing, a button label wider than its row wraps inside its button; without it,
  every label at its maximum stays on one line.
- Audio unlocks at `pointerdown` for a mouse and at `pointerup` for a touch or a pen, the events
  browsers count as an activation, and at every key press.
- The start script, on every document, gives focus back at `load` to the element the browser took it
  from as it scrolled to the fragment's target, when that element is on the display; otherwise focus
  goes to the section of the address, or to the first block on the display. A click away from every
  control before load leaves focus on the page, as the browser does.
- At an address with a fragment, the gate gives connect focus at its first frame unless the
  visitor has moved focus before then: a Tab or a pointer press, which the start script records. A
  key that moves no focus (Shift, an arrow) does not count; a click on the gate away from its
  controls does, as a pointer press.
- A fragment typed in the address bar is shown as a link of the contents is: its section is shown,
  at the top of the window when the page scrolls, and takes focus. Only the entry the browser has
  just created is handled so; Back and Forward to that entry later follow the rule of Back and
  Forward.
- The website turns the browser's scroll restoration off on every history entry that `popstate`
  reports, entries the browser created for a fragment included, so that Back and Forward follow the
  website's rule in every browser.
- On a page that scrolls as a document, the scroll to a fragment's target is
  `window.scrollBy(0, top of the target)`, which takes effect in every browser; no style sets a
  scroll margin or padding.
- While the gate shows, its inline style hides the page under it from the first parse, as the
  stylesheet does once loaded, so that a key pressed before the stylesheet has loaded reaches only
  the gate. A Tab counts as the visitor moving focus only when it focuses an element.
- The browser tests of a key pressed before the gate's first frame run in Chromium and WebKit, which
  can hold that frame and check that the key came first. Firefox handles a key only once it has laid
  the page out and runs that frame at its next rendering update, which no test can hold back; the
  test lists say so.
- An entry that Firefox replaces without `popstate` (the address shown, loaded again with its
  fragment) gets its key back through the Navigation API's `currententrychange` event, which Firefox
  has since version 147; in an older Firefox, Back to such an entry starts at its target, not at its
  place, as no other event lets the page see that replacement.
- The terminal forgets an entry's scroll position each time it splits the entry's page into
  screens; shown again where the page scrolls without a position, the entry starts at the section of
  its fragment or at its top. A reload returns a page that scrolls to the place of its entry once
  the terminal's first layout has made it tall enough.
- On Back and Forward within a page, focus on the command line, a button of the status bar or a link
  of the menu stays only while it is on the display, and otherwise moves to the section of the
  address or the first block on the display. After a page change, focus stays on the menu link that
  was followed only while the new page leaves it on the display, and otherwise moves to the main
  area.
- When the application cannot start, the place after a reload is the browser's own restoration and
  the start script's scroll to the fragment's target.

## Open questions (French, tu; append to "Open questions for Jonathan")

- Bouton de connexion de l’écran d’accueil (`ui_gate_connect`) : son libellé est désormais limité à
  30 caractères, pour qu’il tienne sur une ligne à côté du curseur clignotant sur un écran de 320 px
  de large. Si tu préfères garder 32 caractères, le libellé passerait sur deux lignes sur les plus
  petits téléphones : qu’en penses-tu ?
- Titre de l’intro : il tient sur une seule ligne. Pour que ses lettres gardent 14 px au moins sur un
  téléphone de 320 px, le Studio refuse désormais un titre (Intro, champ Titre) de plus de
  17 caractères, espaces compris. Quand le champ est vide, l’intro reprend ton nom complet en
  capitales ; ce nom n’est pas limité, car il sert aussi au titre de l’accueil et aux données
  structurées, mais l’aperçu de l’intro t’avertit s’il dépasse 17 caractères. Un titre saisi
  s’affiche tel que tu l’écris, sans être mis en capitales. Ces règles te conviennent-elles, ou
  préfères-tu que la limite s’applique aussi au nom du profil, ou que le titre saisi soit toujours
  mis en capitales ?
- Focus au chargement d’une adresse avec ancre : quand la page défile jusqu’à la section et que
  l’élément atteint par Tab avant la fin du chargement (le lien d’évitement en haut de page) n’est
  plus visible, le site met le focus sur la section elle-même. Et un clic hors de tout contrôle avant
  la fin du chargement laisse le focus sur la page, comme le fait le navigateur. Ces deux
  comportements te conviennent-ils ?
- Ancre tapée dans la barre d’adresse (par exemple `/legal#privacy-policy`) : la section s’affiche
  et prend le focus, comme avec un lien du sommaire. Si tu reviens ensuite sur cette entrée avec
  Précédent ou Suivant, la règle habituelle s’applique : la page revient à l’endroit où tu l’avais
  laissée, et le focus reste où il est s’il est visible, sinon il va à la section (ou au premier
  bloc visible). Ça te convient, ou préfères-tu que Précédent et Suivant ramènent plutôt à la
  section de l’ancre ?
- Tab avant l’écran noir dans Chromium : à une adresse avec ancre, si tu appuies sur Tab avant que
  l’écran noir n’apparaisse, Chromium retire le focus en faisant défiler la page vers la section, et
  le site ne le rend qu’une fois la page entièrement chargée ; entre-temps, le focus reste sur le
  document (environ une seconde dans les tests, davantage si le script principal arrive lentement).
  Veux-tu que le focus soit rendu dès la première image de l’écran noir, au prix d’un script en
  ligne un peu plus gros ?
- Focus après un rechargement : la page revient à l’endroit où tu l’avais laissée, mais le focus
  repart du document, comme le font les navigateurs ; le premier Tab va donc sur le lien d’évitement
  en haut de la page, et la page remonte en haut. Ça te va, ou préfères-tu que le premier Tab parte
  du premier élément visible à l’écran ?

## Manual checks (append to the manual checks of DEPLOYMENT.md or PROGRESS, as the file does)

- On a real phone (Chrome Android, Firefox Android, Safari iOS): after a reload of a page with the
  intro already seen, the first tap on the text or on a menu link starts the hum; with a pen
  (Surface, iPad with Apple Pencil), the first press does.
- Desktop Firefox and Safari at `/legal#terms-of-use` on a throttled network: a Tab or a click on a
  gate control before the page has loaded keeps focus there once it has.
- Windows and macOS with scroll bars always shown, 320 px wide with text spacing: `/contact` without
  JavaScript does not scroll sideways, and a 36-column logo is drawn whole and smaller.
- In the Studio, in French: a 31-character gate label and an 18-character intro title are refused
  with a message that says how to fix them; the intro preview's warning reads well.
- With reduced motion and a text-spacing bookmarklet on a 320 px phone, the still name wraps onto
  two centred lines with no letter cut off.
- Desktop Firefox on a throttled network at `/legal#terms-of-use`, intro already seen: several Tabs
  during the load leave focus on something visible, never on the page itself.
- Desktop Safari at `/legal#terms-of-use` on a first visit: Shift pressed before the gate appears
  leaves focus on connect once the page has loaded.
- Desktop Safari in a small window where `/legal` scrolls: follow a link of the contents, type
  another fragment in the address bar, read further down, then Back and Forward: the page returns
  to where it was left, not to the fragment, and focus stays visible.
- With NVDA (Firefox, Chrome) and VoiceOver (Safari): a fragment typed in the address bar on a page
  that scrolls announces its section, and the next Tab continues from it.
- With the website's script blocked (or a client entry that never starts): two Tabs before the page
  is laid out as a document leave focus on a visible block.
- Desktop Firefox on a throttled network (developer tools, Network, "Slow 3G"), in a new private
  window: open `/legal#terms-of-use` and press Tab during the load, before the black screen
  appears; once the page has loaded, focus is visible on `[ Click to connect ]` (or the control Tab
  reached), never on the page itself, and nothing of the page shows under the black screen; the same
  at `/`.
- Desktop Firefox and Safari: type the address shown, with its fragment, in the address bar; scroll;
  type another fragment; then Back: the page returns to where it was left.
- Chrome on Android: scroll `/legal`, reload: the page returns to the same place.
- On a phone: open `/legal` while the page is split, leave for another site and come back with Back,
  follow a menu link, turn the phone so that `/legal` scrolls, and come back with Back: the page
  starts at its top or at the section of its fragment.
- At 400 % zoom with a screen reader: follow the menu link to `/contact`; the title is announced and
  focus is on the main area.
