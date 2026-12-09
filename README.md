# ISC Holiday Pass

Application web en français pour un pilote de fidélité entre deux cafés. Les étudiants créent leur pass au premier café et présentent leur QR au second. Un scan identifie le profil. Le serveur confirme le montant payé pour enregistrer une visite.

## Démarrage

Avec Node.js 24 ou supérieur, lancer `npm ci` puis `npm start` et ouvrir http://localhost:3000. Le port est configurable avec PORT. `npm test` vérifie le parcours sur une base temporaire.

Les clés STAFF_KEY et ADMIN_KEY dans le fichier local .env donnent accès aux onglets Service et Administration. Sur une nouvelle installation, définir ces deux secrets dans l’environnement ou dans .env pour les conserver. En leur absence, le serveur génère des clés temporaires et les affiche dans sa console. Les sessions équipe expirent après huit heures.

## Utilisation

- L’étudiant indique son prénom et éventuellement son téléphone. Le navigateur conserve son accès personnel. Il peut télécharger son QR pour le présenter même hors connexion.
- Le personnel scanne le QR ou saisit le numéro imprimé sous le code dans le passeport, puis confirme le paiement en dinars tunisiens. Les montants sont conservés en millimes.
- L’administrateur retrouve les profils, les paiements, les visites, le montant total, les retraits et le pourcentage des acheteurs revenus au moins une fois.
- Le pilote couvre une saison. La clôture manuelle est définitive. Après clôture, chaque profil ayant au moins une visite payante peut retirer une seule commande offerte. Le personnel confirme sa remise dans Service.

## Mise en ligne

Servir l’application Node derrière HTTPS pour la caméra des téléphones. Conserver le répertoire DATA_DIR (par défaut data/) sur un disque persistant et sauvegarder la base SQLite avec son mécanisme de sauvegarde en ligne, ou copier le répertoire complet serveur arrêté. Le navigateur de l’équipe doit pouvoir joindre ce serveur pour enregistrer les paiements. Le QR contient uniquement un identifiant de pass. L’accès au profil étudiant est conservé séparément sur l’appareil d’inscription.
