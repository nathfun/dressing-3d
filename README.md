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

Le workflow `.github/workflows/pages.yml` publie sur GitHub Pages (lancement manuel pour l'instant).
Pages sur un dépôt privé demande un compte GitHub Pro ; sinon, rendre le dépôt public ou héberger ailleurs,
puis activer Pages (Settings > Pages > Source : GitHub Actions) et le déclenchement sur push.

Pour un hébergeur qui ne sert pas les fichiers `.glb`, construire avec l'avatar intégré au JavaScript :

```bash
VITE_EMBED_AVATAR=1 npm run build
```

## Crédits

L'avatar de démo (`src/assets/avatar-defaut.glb`) est le modèle « Xbot » des exemples de three.js
(personnage Mixamo), utilisé ici comme mannequin provisoire.
