# Pousse, première tâche : prototype de synchronisation (v0)

À coller dans Claude Code après avoir décompressé ce dossier à la racine d'un nouveau dépôt.

---

Lis `CLAUDE.md` et `docs/conception.md`. Avant d'écrire du code, pose-moi la seule question encore ouverte qui bloque : Angular ou React.

Ensuite, construis un prototype minimal qui valide la synchronisation chiffrée via Google Drive, sans aucune interface soignée :

1. Une app Capacitor nommée Pousse (Android en priorité) avec un seul écran de test.
2. Connexion Google avec le scope `drive.file` uniquement.
3. Génération d'une clé de carnet aléatoire (libsodium), stockée localement.
4. Création d'un dossier `Carnet-test` sur Drive et écriture d'un événement « mesure » chiffré (XChaCha20-Poly1305) dans `events/`.
5. Affichage de la clé sous forme de QR code.
6. Sur un second appareil : scan du QR code, connexion Google, sélection du dossier partagé via le sélecteur Google, lecture et déchiffrement de l'événement.

À la fin, rédige `docs/prototype-v0.md` avec ce qui a marché, ce qui a bloqué (permissions Drive, sélecteur, partage du dossier, CORS) et ce que ça change pour la v2.

Contraintes : vérifie la documentation à jour de chaque bibliothèque avant de l'utiliser, n'invente aucune donnée médicale, n'ajoute aucun SDK tiers d'analytics.
