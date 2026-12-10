# ISC Holiday Pass

Pass de fidélité entre deux cafés du même propriétaire. Les étudiants créent leur pass depuis l’affiche du café proche de l’ISC, puis le montrent au second café pendant les vacances. L’équipe scanne le QR code et saisit l’addition. Le gérant suit les inscriptions, les visites et les récompenses.

Application Node.js sans étape de build : Express, SQLite intégré à Node, JavaScript natif dans le navigateur. Interface en français, montants en millimes affichés en DT.

## Démarrer

Node.js 24 ou plus récent.

```
npm ci
npm start
```

Le site s’ouvre sur http://localhost:3000. Les étudiants utilisent `/`, l’équipe `/equipe/`.

Deux codes ouvrent l’espace équipe. `STAFF_KEY` donne le scanner. `ADMIN_KEY` donne le scanner, le tableau de bord et les réglages. Sans ces variables, le serveur crée des codes temporaires et les affiche dans sa console. Elles se placent dans l’environnement ou dans un fichier `.env`. Changer un code déconnecte tous ceux qui utilisaient l’ancien.

## Démonstration

```
npm run demo
```

Le serveur de démonstration écoute sur http://127.0.0.1:3100 avec une base temporaire et 46 étudiants d’exemple. Les codes sont `service-demo` et `admin-demo`. La page `/simulation` montre le téléphone de l’étudiant et celui de l’équipe côte à côte. `DEMO_EMPTY=1 npm run demo` démarre sans étudiant. Rien de tout cela n’existe sur le serveur réel.

## Les règles

- **Une visite comptée par étudiant et par jour.** Une seconde addition le même jour est enregistrée dans le chiffre d’affaires, sans nouveau rond sur la carte. Le jour est celui du café (`CAFE_TIMEZONE`, `Africa/Tunis` par défaut).
- **Une addition minimum** pour qu’une visite compte, 1 DT par défaut.
- **Des paliers de récompenses** par nombre de visites. La carte compte autant de visites que le dernier palier. Quand elle est pleine, la visite suivante ouvre une nouvelle carte. Une récompense gagnée reste à retirer jusqu’à sa remise. Dès qu’une récompense a été remise, le nombre de visites des paliers ne change plus jusqu’à la campagne suivante ; les noms, si.
- **L’addition, au choix du gérant.** Soit l’équipe la saisit à chaque visite, soit un scan suffit : la visite est alors enregistrée sans montant et l’addition minimum ne s’applique pas.
- **La remise des récompenses, au choix du gérant.** Le jour où la récompense est gagnée, ou à partir du lendemain pour que l’étudiant revienne.
- **Une campagne à la fois.** Le gérant la termine depuis le tableau de bord. Les inscriptions et les visites s’arrêtent, les récompenses gagnées restent à remettre. Il peut ensuite en ouvrir une nouvelle : les cartes repartent de zéro, les pass restent valables.

Le gérant change tout cela dans `/equipe/#reglages` : nom de la campagne, noms des cafés, adresse, paliers, limite par jour, saisie de l’addition, addition minimum, remise des récompenses, carte. Les valeurs de départ sont des exemples, signalés comme tels tant que les réglages n’ont pas été enregistrés.

## Pass perdu

Le pass tient dans un cookie conservé 400 jours sur le téléphone. Si l’étudiant change de téléphone ou vide son navigateur, l’équipe touche « Pass perdu ? » sur le scanner, le retrouve par son prénom ou son numéro et lui donne un code à six chiffres. Le code vaut dix minutes et une seule fois. Un numéro de téléphone ne peut créer qu’un pass : une seconde inscription renvoie vers cette récupération.

## Mise en ligne sur Railway

Le dépôt contient un `Dockerfile` et un `railway.json`. Le contrôle de santé interroge `/api/health`.

### Variables

| Variable | Rôle |
| --- | --- |
| `STAFF_KEY` | Code du service. À définir. |
| `ADMIN_KEY` | Code du gérant. À définir. |
| `DATA_DIR` | Dossier de la base. `/data` dans l’image. |
| `TRUST_PROXY` | Nombre de proxys devant l’application. `1` dans l’image. |
| `CAFE_TIMEZONE` | Fuseau du café. `Africa/Tunis` par défaut. |

`REWARD_VISITS` ne sert plus qu’une fois, pour reprendre une base de la première version.

### Le disque, à faire avant d’ouvrir aux étudiants

Le disque du conteneur est effacé à chaque déploiement. Sans volume, tous les pass disparaissent.

1. Dans Railway, créer un volume et l’attacher au service.
2. Régler son chemin de montage sur `/data`.
3. Redéployer.

Vérifier ensuite : le journal du service ne doit pas afficher `WARNING: no Railway volume is mounted`, et le tableau de bord ne doit pas afficher l’avertissement sur le disque. Créer un pass, redéployer, puis rouvrir le site : le pass doit être encore là.

Un service avec volume ne tourne qu’en un exemplaire, et Railway annonce une courte coupure à chaque redéploiement.

### L’adresse des visiteurs

Les limites d’essais (codes d’accès, inscriptions, codes de récupération) comptent par adresse. Quand `TRUST_PROXY` est défini, le serveur lit l’adresse dans `X-Real-IP`, l’en-tête que Railway documente, et à défaut dans `X-Forwarded-For`. Pour vérifier après la mise en ligne : connecté en gérant, ouvrir `/api/team/session`. Le champ `address` doit être votre adresse publique. Si c’est une adresse interne, les limites s’appliquent à tout le monde à la fois : le signaler avant d’ouvrir aux étudiants.

### Sauvegardes

Deux moyens, à utiliser ensemble.

- **Railway.** Dans les réglages du service, onglet Backups, activer une sauvegarde quotidienne du volume. La restauration se fait depuis le même onglet.
- **Téléchargement.** Dans le tableau de bord, « Télécharger une sauvegarde » donne une copie complète de la base, cohérente même pendant le service. À faire chaque semaine et avant chaque nouvelle campagne. Le fichier contient les numéros de téléphone et les clés des pass : le garder pour soi.

Pour restaurer un fichier téléchargé : arrêter le service, remplacer `pass.sqlite` dans le dossier de données, supprimer `pass.sqlite-wal` et `pass.sqlite-shm`, puis redémarrer.

Les exports CSV du tableau de bord (étudiants, paiements) servent à l’analyse dans un tableur. Ils ne remplacent pas une sauvegarde.

## Données personnelles

Le site demande un prénom et, au choix, un numéro de téléphone, avec une case d’accord. La notice est sur `/confidentialite`. Le contact affiché se règle dans les réglages. Le gérant peut supprimer un pass depuis sa fiche : le prénom, le numéro et la note disparaissent, les additions restent dans les totaux. Les obligations légales du café envers l’INPDP restent à vérifier par son propriétaire.

## Tests

```
npm test
```

Chaque test lance un vrai serveur sur une base temporaire : parcours complet, limite par jour, paliers, récupération, doublon de numéro, sessions conservées après redémarrage, limites d’essais derrière un proxy, campagnes, exports, sauvegarde, reprise d’une ancienne base.

## Organisation du code

- `server.js` : configuration et démarrage.
- `lib/db.js` : schéma et migrations. `lib/store.js` : pass, visites, récompenses. `lib/admin.js` : tableau de bord et réglages. `lib/routes.js` : API.
- `public/student/` : parcours étudiant. `public/team/` : scanner, tableau de bord, réglages. `public/shared/core.js` : éléments communs. `public/style.css` : toute la mise en forme.
- `simulation/` : données et page de démonstration.

Les polices Gabarito et Caveat (licence SIL Open Font 1.1) sont servies depuis `public/fonts/`.
