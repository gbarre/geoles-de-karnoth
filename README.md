# Les Geôles de Karnoth

Dungeon crawler en 3D subjective, case par case et en temps réel, au style
pixelisé des années 90. Il se joue dans le navigateur, sur ordinateur comme
sur téléphone, sans installation.

## Jouer

En ligne :
`https://gbarre.github.io/geoles-de-karnoth/`

En local : ouvrir `index.html` dans un navigateur, ou lancer un petit serveur :

```bash
python3 -m http.server 8000
```

## Commandes

| Touche (AZERTY)        | Action                      |
| ---------------------- | --------------------------- |
| Z / S, haut / bas      | Avancer, reculer            |
| A / E, gauche / droite | Tourner                     |
| Q / D                  | Pas de côté                 |
| Espace, clic           | Frapper, ouvrir, fouiller   |
| 1, 2, 3                | Sorts                       |
| 4, 5                   | Potions de vie, de mana     |
| C, Échap               | Carte, pause                |

## Générateur de donjon

Le menu « Générateur de donjon » règle le nombre d'étages (3, 5, 8 ou 12),
la taille, la quantité de monstres et la graine. La même graine avec les mêmes
réglages redonne le même donjon.

Un donjon se partage par un lien :

```text
https://gbarre.github.io/geoles-de-karnoth/#d-5-1-1-dragon
                                              │ │ │ └ graine (a-z, 0-9)
                                              │ │ └ monstres : 0 peu, 1 normal, 2 horde
                                              │ └ taille : 0 petite, 1 moyenne, 2 grande
                                              └ étages : 3, 5, 8 ou 12
```

## Mise en ligne

1. Dans le dépôt GitHub, ouvrir **Settings > Pages**.
2. Sous **Source**, choisir **GitHub Actions**.
3. Pousser sur `main` : les tests passent, puis le jeu est publié.

## Organisation

| Fichier       | Rôle                                                   |
| ------------- | ------------------------------------------------------ |
| `index.html`  | Page et interface                                      |
| `js/level.js` | Objets, monstres, équilibrage, génération des donjons  |
| `js/art.js`   | Dessins et textures, entièrement générés par le code   |
| `js/view.js`  | Rendu 3D                                               |
| `js/sound.js` | Bruitages et musique synthétisés                       |
| `js/game.js`  | Règles, combats, commandes, sauvegardes                |
| `tests/`      | Vérifie que chaque donjon généré est finissable        |
| `vendor/`     | three.js r128 et polices, avec leurs licences          |

Le jeu n'appelle aucun serveur externe. La sauvegarde reste dans le navigateur.

## Tests

Avec Node.js 22 ou plus récent, sans dépendance à installer :

```bash
node --test
```
