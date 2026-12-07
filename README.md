# Mon dressing

App perso de dressing, inspirée d'Acloset : tes vêtements en photos vitrine, des tenues proposées selon
la météo, la gestion de la lessive et l'essayage virtuel par IA.

App en ligne (GitHub Pages) : https://nathfun.github.io/dressing-3d/

## Fonctionnalités

- **Aujourd'hui** : météo locale (Open-Meteo) et tenue du jour composée avec ce qui est propre, en collage.
  « Une autre » relance, « Je porte ça » compte un port pour chaque pièce, « Essayer sur moi » lance l'essayage IA.
- **Dressing** : grille de photos vitrine, filtres (hauts, vestes, bas, chaussures, à laver), fiche de chaque
  pièce (nom, type, couleur, nombre de ports, lien du produit). Bandeau « x pièces à laver » + « Lessive faite ».
- **Ajout par photo** : prends ton vêtement en photo, même à l'arrache. Le serveur fait une recherche
  Google Lens, tu touches le bon produit, et sa photo officielle (détourée) s'ajoute avec nom, type et couleur.
- **Tenues** : créateur façon collage (veste, haut, bas, chaussures), « Surprends-moi », tenues enregistrées.
- **Moi** : ta photo en pied pour l'essayage, statistiques, réglages du serveur.

Lessive : nombre de ports avant lavage par type (t-shirt 1, pull 3, short 3, pantalon 5, veste 10).
Une pièce à laver n'est plus proposée dans les tenues du jour.

Les données restent dans le navigateur (IndexedDB) : rien n'est envoyé ailleurs que vers ton serveur.

## Lancer en local

```bash
npm install
npm run dev
```

## Serveur (NAS) : recherche Google Lens + essayage IA

Le serveur est dans `server/` : un seul fichier, Node 18 ou plus, aucune dépendance. Il garde les clés
d'API secrètes ; l'app ne les voit jamais.

1. Crée les comptes :
   - [SerpApi](https://serpapi.com) pour la recherche Google Lens (gratuit : 250 recherches par mois).
   - [fal.ai](https://fal.ai) pour l'essayage virtuel [FASHN v1.6](https://fal.ai/models/fal-ai/fashn/tryon/v1.6)
     (payé à l'usage, environ 0,075 $ par vêtement essayé).
2. Copie `server/` sur le NAS et lance :

   ```bash
   SERPAPI_KEY=ta_cle_serpapi \
   FAL_KEY=ta_cle_fal \
   APP_TOKEN=un_mot_de_passe_long \
   ALLOWED_ORIGIN=https://nathfun.github.io \
   PORT=8787 \
   node server.mjs
   ```

   Sans clé, chaque fonction démarre en mode démo (résultats simulés) pour tester le branchement.
3. Rends-le joignable en HTTPS (comme ton serveur de casino) : l'app étant en HTTPS, le navigateur refuse
   d'appeler un serveur en simple HTTP.
4. Dans l'app, onglet **Moi** : adresse du serveur + mot de passe (`APP_TOKEN`), puis « Tester ».

Endpoints : `POST /api/lens` (image brute, 500 Ko max, l'app compresse avant envoi),
`GET /api/image?url=` (récupère l'image produit choisie), `POST /api/essayage` (JSON : ta photo + vêtements ;
le bas, puis le haut, puis la veste ; chaussures non gérées), `GET /api/health`.
Avec `STATIC_DIR=../dist`, le serveur sert aussi l'app.

## Mise en ligne

`.github/workflows/pages.yml` publie sur GitHub Pages à chaque push sur `main`
(Settings > Pages > Source : GitHub Actions).
