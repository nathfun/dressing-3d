# Dressing 3D (prototype)

Prototype de l'app de dressing : un avatar 3D animé qu'on habille avec ses propres vêtements.

## Ce que fait le prototype

- Avatar 3D animé (respiration, défilé, tour sur lui-même quand on enfile un vêtement), rotation et zoom au doigt.
- Penderie avec 12 vêtements de démo ; on touche une carte ou on la fait glisser sur l'avatar pour l'enfiler.
- « Surprends-moi » compose une tenue (haut + bas + chaussures, parfois une veste) avec un contraste clair / foncé.
- Ajout d'un vêtement par photo : la couleur dominante est détectée automatiquement, la photo sert de vignette.
- « Mon avatar » charge ton propre avatar 3D au format `.glb` (squelette de type Mixamo).

## Comment marche l'habillage

Chaque vêtement est une « coque » générée à partir du corps de l'avatar : on garde les zones du maillage
pilotées par certains os (torse et bras pour un t-shirt, bassin et jambes pour un pantalon...), puis on les
gonfle légèrement. La coque partage le squelette du corps, donc elle suit toutes les animations et s'adapte
à n'importe quelle morphologie. Voir `src/garments.js`.

Limite assumée : ce sont des vêtements « moulants » de couleur ou à motif simple, pas encore la vraie coupe
ni l'imprimé exact de ta photo. C'est l'étape suivante (modèles 3D de vêtements + texture tirée de la photo).

## Avoir son propre avatar réaliste

Crée un avatar à partir d'un selfie avec un service comme MetaPerson (Avatar SDK) ou Avaturn, exporte-le en
`.glb`, puis charge-le avec le bouton « Mon avatar ». Les animations de démo lui sont appliquées si son
squelette suit la convention Mixamo.

## Lancer en local

```bash
npm install
npm run dev
```

## Mise en ligne

L'app est publiée sur GitHub Pages à chaque push sur `main` : https://nathfun.github.io/dressing-3d/

Pour un hébergeur qui ne sert pas les fichiers `.glb`, construire avec l'avatar intégré au JavaScript :
`VITE_EMBED_AVATAR=1 npm run build`.

## Photo à l'arrache → photo vitrine (serveur sur le NAS)

Quand tu ajoutes un vêtement en photo, l'app l'envoie à ton serveur, qui fait une recherche Google Lens
(via [SerpApi](https://serpapi.com/google-lens-api)) et te propose les produits qui ressemblent. Tu touches
le bon : sa photo officielle, son nom, son type et sa couleur remplissent la fiche.

Le serveur est dans `server/` : un seul fichier, Node 18 ou plus, aucune dépendance.

1. Crée un compte gratuit sur [serpapi.com](https://serpapi.com) (250 recherches par mois) et copie ta clé.
2. Copie le dossier `server/` sur le NAS, puis lance :

   ```bash
   SERPAPI_KEY=ta_cle \
   APP_TOKEN=un_mot_de_passe_long \
   ALLOWED_ORIGIN=https://nathfun.github.io \
   PORT=8787 \
   node server.mjs
   ```

   Sans `SERPAPI_KEY`, il démarre en mode démo (résultats simulés) pour tester le branchement.
3. Rends-le joignable en HTTPS (même méthode que ton serveur de casino : reverse proxy du NAS ou autre).
   L'app étant en HTTPS, le navigateur refuse d'appeler un serveur en simple HTTP.
4. Dans l'app, roue dentée : adresse du serveur + mot de passe (`APP_TOKEN`), puis « Tester ».

### Essayage virtuel par IA

Bouton « Essayer sur moi » : ta photo en pied + la tenue en cours (vêtements ajoutés en photo) sont envoyées
au serveur, qui appelle [FASHN v1.6 sur fal.ai](https://fal.ai/models/fal-ai/fashn/tryon/v1.6) un vêtement
après l'autre (bas, puis haut, puis veste). Environ 0,075 $ par vêtement essayé. Les chaussures ne sont pas
gérées par ce modèle. Ajoute `FAL_KEY=ta_cle_fal` aux variables du serveur ; sans clé, mode démo.

La clé SerpApi ne quitte jamais le NAS. `APP_TOKEN` évite que quelqu'un d'autre consomme ton quota.

Endpoints : `POST /api/essayage` (JSON : ta photo + vêtements), `POST /api/lens` (image brute, 500 Ko max, l'app compresse avant envoi), `GET /api/image?url=`
(récupère l'image produit choisie), `GET /api/health`. Avec `STATIC_DIR=../dist`, le serveur sert aussi l'app.

## Crédits

L'avatar de démo (`src/assets/avatar-defaut.glb`) est le modèle « Xbot » des exemples de three.js
(personnage Mixamo), utilisé ici comme mannequin provisoire.
