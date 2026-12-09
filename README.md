# ISC Holiday Pass

Application web en français pour un pilote de fidélité entre deux cafés. Les étudiants créent leur pass au premier café et présentent leur QR au second. Un scan identifie le profil. Le serveur confirme le montant payé pour enregistrer une visite.

## Démarrage

Avec Node.js 24 ou supérieur, lancer `npm ci` puis `npm start` et ouvrir http://localhost:3000. Le port est configurable avec PORT. `npm test` vérifie le parcours sur une base temporaire.

La page / est réservée au parcours étudiant. L’équipe ouvre /equipe/ directement. STAFF_KEY donne accès au scanner. ADMIN_KEY donne accès au scanner et au tableau de bord avec une seule connexion. Sur une nouvelle installation, définir ces deux secrets dans l’environnement ou dans .env pour les conserver. En leur absence, le serveur génère des clés temporaires et les affiche dans sa console. Les sessions équipe expirent après huit heures.

## Utilisation

- L’étudiant indique son prénom et éventuellement son téléphone. Le navigateur conserve son accès personnel. Il peut télécharger son QR pour le présenter même hors connexion.
- Le personnel scanne le QR ou saisit le numéro imprimé sous le code dans le passeport, puis confirme le paiement en dinars tunisiens. Les montants sont conservés en millimes.
- L’administrateur retrouve les profils, les paiements, les visites, le montant total, les retraits et le pourcentage des acheteurs revenus au moins une fois.
- Configurer REWARD_VISITS avant la saison (3 par défaut). Le passeport affiche le total payé et le nombre de visites restantes. Le pilote couvre une saison. La clôture manuelle est définitive. Dès la troisième visite payante (seuil par défaut), le pass permet de retirer un article offert une seule fois, y compris après la clôture. Le personnel confirme sa remise dans Service.

Le lien /?origine=isc identifie les inscriptions issues du lien distribué au premier café. Le tableau de bord mesure leur conversion en acheteurs. Les anciennes inscriptions restent sans origine attribuée. Les graphiques journaliers utilisent la date locale de l’appareil.

## Mise en ligne

Servir l’application Node derrière HTTPS pour la caméra des téléphones. Conserver le répertoire DATA_DIR (par défaut data/) sur un disque persistant et sauvegarder la base SQLite avec son mécanisme de sauvegarde en ligne, ou copier le répertoire complet serveur arrêté. Le navigateur de l’équipe doit pouvoir joindre ce serveur pour enregistrer les paiements. Le QR contient uniquement un identifiant de pass. L’accès au profil étudiant est conservé séparément sur l’appareil d’inscription.

## Démonstration locale

Lancer `npm run demo`. Ouvrir http://127.0.0.1:3100 pour le pass étudiant, et /equipe/ dans un autre onglet. Codes de démonstration : service-demo et admin-demo. Le serveur de démonstration écoute uniquement sur la machine locale et crée une base temporaire distincte à chaque lancement. La carte et les prix sont des exemples.

Créer un pass puis le présenter, ou copier son numéro dans Service. Le scan accueille l’étudiant sur son pass ouvert. Choisir les quantités, vérifier le total et confirmer le paiement pour compter une visite. La troisième visite débloque l’article offert. Le lien d’invitation permet à un ami sur un autre navigateur de créer son propre pass. L’administrateur peut ouvrir une fiche depuis les derniers scans pour consulter les achats et enregistrer une note interne.
