# Planificateur menus

Menus de la semaine du jeudi au mercredi, recettes lues depuis leur adresse, liste de courses calculée selon le nombre de personnes.

[![Installer sur Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/vlbleblond/solaire/tree/main/menus)

- `public/` : l'appli. Elle s'ouvre hors connexion et garde une copie des données dans le téléphone.
- `src/worker.js` : lit les recettes et garde les menus (base D1). Un seul espace par installation, protégé par un code.
- `src/recette.js` : lit la fiche normalisée (schema.org/Recipe) des sites de cuisine.
- `npm test` : vérifie la lecture des ingrédients, le calcul des quantités et la fusion entre deux téléphones.

La première personne qui ouvre l'appli crée l'espace. Le lien d'invitation donne accès aux menus : ne pas le publier.
