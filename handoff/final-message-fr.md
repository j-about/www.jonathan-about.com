Bonjour Jonathan,

Le dépôt `j-about/www.jonathan-about.com` est prêt sur `master` (dernier commit `HEAD`, CI verte
sur chaque job, CodeQL vert).

**Ce qui a été construit**

- Un site React 19.3.1 au rendu serveur (React Router 8.5.3 en mode déclaratif, serveur Node.js
  26.14.0 maison), présenté comme un terminal : pages compétences, projets, formation, contact et
  mentions légales, commandes, pagination par écrans, barre d’état, son synthétisé.
- Une intro en hommage à l’ouverture de _The Matrix_, recréée de zéro (Three.js 0.187.0, repli
  Canvas 2D, version fixe pour le mouvement réduit, polices libres, son synthétisé, ton nom à la
  place du titre) : aucune image, aucun son ni logo du film.
- Directus 12.7.0 sur PostgreSQL 18 : modèle, rôles, flux et textes du Studio en français
  versionnés, contenu de départ importé, deux interfaces du Studio (art ASCII, aperçu de l’intro),
  invalidation du cache du site en une seconde environ après un enregistrement.
- Une pile locale en une commande, la CI (format, types, tests unitaires, images, tests navigateur
  Chromium/Firefox/WebKit, Lighthouse, audit, secrets, CodeQL) et le déploiement vers Dokploy, qui
  se met en attente proprement tant que Dokploy n’est pas configuré.
- La documentation : `README.md`, `DEPLOYMENT.md` et `docs/` (architecture, contenu, intro, son,
  accessibilité, sécurité, mesures, décisions, avancement dans `docs/PROGRESS.md`).

**Comment le lancer**

```bash
scripts/stack.sh
```

Studio : http://localhost:8055/admin (identifiants `ADMIN_EMAIL` et `ADMIN_PASSWORD` du fichier
`.env` généré) ; site : http://localhost:3000. `scripts/stack.sh down` l’arrête,
`scripts/stack.sh reset` efface aussi ses données.

**Ce qui a été vérifié, et comment**

- CI : RUNS.
- En local sur le code final : FIGURES.
- Mesures (`docs/measurements.md`) : 89,6 ko de JavaScript compressé par page (budget 100 ko),
  Lighthouse à 100 partout, LCP d’environ 0,76 s, CLS nul ; aucun des 210 chargements mesurés n’a
  mis 3 s à démarrer, processeur ralenti jusqu’à vingt fois.
- Revues indépendantes : REVIEWS.

**Questions ouvertes** (détaillées dans `docs/PROGRESS.md`)

QUESTIONS

**Étapes manuelles**

- `DEPLOYMENT.md`, « Manual steps for Jonathan », étapes 1 à 7 : clé d’API Dokploy et variables du
  dépôt, DNS, mot de passe Directus, identifiants Tag Manager et Cookiebot avec les réglages de
  consentement de chaque balise, hébergeur des mentions légales, clé de licence, contrôles après le
  premier déploiement.
- La liste de contrôle manuelle de `docs/accessibility.md` (NVDA, VoiceOver, fréquence d’images de
  l’intro sur un portable moyen).

**Notes sur la session**

NOTES
