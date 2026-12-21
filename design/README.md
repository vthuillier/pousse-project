# Design de Pousse

Maquettes de 9 écrans de téléphone (390 × 844), réalisées dans le canevas de design de Claude. Elles servent de référence visuelle : l'app doit reprendre leur structure, leur code couleur et leur typographie, pas leur code.

- `captures/` : images des écrans à consulter en priorité.
  - `ecrans-1-a-4.png` : Bienvenue, Profil de l'enfant, Clé de secours, Accueil.
  - `ecrans-5-a-8.png` : Ajout rapide, Croissance, Vaccins, Inviter l'autre parent.
  - `ecran-9.png` : Fiche d'urgence.
  - `ecrans-4-et-8-version-corrigee.png` : Accueil et Inviter après correction (sous-titre de l'accueil, bas de l'écran d'invitation). C'est cette version qui fait foi.
- `maquettes/*.dc.html` : sources des écrans. Format propre au canevas (balises `x-dc`, `sc-for`, `sc-if`, script `DCLogic`), qui ne s'ouvre pas tel quel dans un navigateur. À lire comme une spécification : dimensions, couleurs, textes, icônes SVG.
- `tokens.json` : couleurs, typographie, rayons et espacements.

## Code couleur

Une couleur par domaine, utilisée partout (icônes, fonds de cartes, onglets, graphiques) :

| Domaine | Couleur | Fond teinté | Texte sur fond teinté |
| --- | --- | --- | --- |
| Actions, boutons principaux | Violet `#6C5CE7` | `#ECE9FD` | `#3D2FB8` |
| Croissance | Turquoise `#13877C` | `#DDF4F1` | `#0B5A52` |
| Santé, vaccins | Corail `#E2543F` | `#FDE7E3` | `#7A2A1D` |
| Rappels, à venir | Jaune `#F5B82E` | `#FFF3D1` | `#6B4C00` |
| Souvenirs, photos | Rose `#E84A8A` | `#FCE4EF` | `#8E2152` |

Neutres : texte `#1E2235`, texte secondaire `#5B6178`, fond d'écran `#F5F6FB`, cartes `#FFFFFF`, bordures `#DCDFEA` et `#E6E8F0`.

## Typographie

- Titres : **Fredoka** 600 (24 à 30 px).
- Texte : **Nunito** 400 à 800 (13 à 17 px ; libellés en 800).

## Écrans

| N° | Fichier | Contenu |
| --- | --- | --- |
| 1 | `Main.dc.html` | Bienvenue : logo Pousse (pousse à deux feuilles turquoise et nom en Fredoka), illustration, promesse, 3 garanties, bouton Commencer |
| 2 | `Profil.dc.html` | Étape 1 sur 2 : photo, prénom, date de naissance, choix fille ou garçon (pour les courbes), à terme ou prématuré avec terme en semaines |
| 3 | `Cle.dc.html` | Étape 2 sur 2 : clé de secours en 6 mots, imprimer ou copier, avertissement, case à cocher obligatoire |
| 4 | `Accueil.dc.html` | Accueil : enfant, état de synchro, à venir, taille et poids, fil chronologique, barre de navigation avec bouton + central |
| 5 | `Ajout.dc.html` | Ajout rapide : 6 types, formulaire de mesure à gros champs, mesuré par |
| 6 | `Croissance.dc.html` | Courbe de taille avec zone OMS, médiane, mesures, tendance en pointillé, mention « pas un avis médical » |
| 7 | `Vaccins.dc.html` | Étapes vaccinales verticales (fait, prévu, à venir). Étapes d'exemple, à remplacer par le calendrier officiel |
| 8 | `Inviter.dc.html` | Invitation de l'autre parent en 3 étapes avec QR code |
| 9 | `Urgence.dc.html` | Aperçu de la fiche d'urgence PDF, choix des rubriques, avertissement de partage |

Les données affichées (Léa, Dr Martin, mesures) sont des exemples.
