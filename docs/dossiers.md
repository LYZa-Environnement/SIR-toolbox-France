# Dossiers d'étude

Code : `frontend/src/lib/dossier/` (format, accès au disque, dossier ouvert,
enregistrement d'un outil), `frontend/src/components/dossier/` (bandeau,
résumé sur l'accueil), `frontend/src/dossier-autonome.ts` (pages autonomes).

Un dossier d'étude est un **vrai dossier sur le disque**, typiquement dans un
dossier OneDrive partagé avec les collègues. Chaque outil utilisé y enregistre
son travail au fil de l'eau ; le dossier se rouvre plus tard, sur le même
poste ou sur celui d'un collègue, et chaque outil reprend où il en était.

**Edge ou Chrome uniquement** : la page lit et écrit dans le dossier choisi par
l'utilisateur (API File System Access, absente de Firefox et Safari). Rien
n'est envoyé à un serveur : le partage passe par la synchronisation OneDrive.

## Deux façons de travailler

L'accueil propose deux entrées :

- **Travailler dans un dossier** : toutes les données d'un site au même
  endroit, rangées par campagne, reprises par les analyses, les exports et
  le modèle 3D (page `/dossier`, `frontend/src/pages/Dossier.tsx`). Le
  dossier ouvert y montre où en est l'étude, étape par étape (Préparer,
  Investiguer, Interpréter, Synthétiser, Vérifier), d'après ce qu'il
  contient, avec l'outil qui fait avancer chaque étape
  (`lib/dossier/parcours.ts`, `components/dossier/Parcours.tsx`).
- **Outil à la volée** : un fichier, un résultat, rien n'est enregistré,
  même si un dossier est ouvert dans l'onglet. Le bandeau l'indique
  (« À la volée ») et propose **Ajouter au dossier…** : les fichiers
  utilisés sont alors déposés dans le dossier, reconnus et rangés
  (`enVolee()`, `passerEnVolee()`, `quitterVolee()` dans `session.ts`).

## Le dossier : données, campagnes, sorties

- **Déposez tout ici** (vue d'ensemble) : rapports du laboratoire, fiches de
  prélèvement, tableaux historiques, logs de forage, points
  d'investigation, chromatogrammes, rejets, documents à vérifier. Chaque
  fichier est copié dans `sources/`, reconnu avec les lecteurs des outils
  (`lib/dossier/reconnaissance.ts`), daté et rangé ; ce qui est incertain
  est marqué « À vérifier » et se corrige sur place (type, matrice, date,
  campagne, régime). Un fichier déposé dans un outil pendant que le dossier
  est ouvert est enregistré de la même façon.
- **Export multi-campagnes** (EQuIS) : le fichier est copié une fois dans
  `sources/`, mais donne un jeu de données par campagne et par matrice
  (champ `extrait` du jeu, par exemple « 2018-12-07|eau »), chacun rangé à
  sa date. Un outil ne reçoit que la partie du fichier de son jeu, sous la
  forme d'un petit CSV aux colonnes EQuIS (`fichierDuJeu` →
  `lecture/fonctions.ts`, `extraire`) : il la lit comme n'importe quel
  rapport.
- **Campagnes** (`lib/dossier/donnees.ts`) : une campagne est un mois,
  toutes matrices confondues (sols, eaux souterraines, gaz du sol, air,
  rejets). Les prélèvements, triés par date, restent
  ensemble tant que l'écart avec le précédent ne dépasse pas 20 jours et que
  l'ensemble tient en 31 jours ; ils prennent le mois où ils commencent
  (« 28 mars – 3 avril » = mars). Une campagne choisie à la main l'emporte.
  Cette règle est la seule du site : le Suivi temporel et le modèle 3D
  l'appliquent aux fichiers déposés hors dossier, et reprennent telle quelle
  la campagne du dossier pour les fichiers qui en viennent. Logs, points, documents
  et tableaux historiques sont des **données du site**, hors campagne. Le
  régime (hautes / basses eaux) est proposé d'après le mois, modifiable ;
  le Suivi et le modèle 3D font de même, les niveaux d'eau ne donnant qu'une
  suggestion.
- **Analyser et exporter** : on coche des campagnes, des matrices et, au
  besoin, des fichiers ; chaque sortie dit si elle est possible avec ces
  données, ou ce qui manque (`lib/dossier/sorties.ts`). « Ouvrir avec ces
  données » ouvre l'outil avec les fichiers déjà chargés
  (`lib/dossier/transmission.ts`, `useTransmission`) : Résultats labo (la
  campagne la plus récente, comparée aux précédentes, avec ses fiches ;
  une matrice à la fois), Conditions de la nappe, Suivi temporel (au moins
  deux campagnes), Interprétation PFAS, Chromatogrammes, Logs de forage
  (logs et résultats sur sols), Points d'investigation, Conformité des
  rejets, Vérification de livrables. Les exports des outils sont rangés
  dans `exports/` et listés dans la vue d'ensemble.
- **Modèle 3D** : lit directement les données du dossier (logs, rapports
  sols / eaux / gaz du sol en µg/m³, fiches, historiques), chacune avec sa
  campagne ; les fichiers des anciens outils ne sont plus lus que pour ce
  que les données du dossier ne contiennent pas.

## Ouvrages, contrôles, réglages, journal

- **Ouvrages** (onglet du dossier, `components/dossier/FicheOuvrage.tsx`,
  `lib/dossier/ouvrage.ts`) : un clic sur un ouvrage — depuis la liste, une
  campagne ou un contrôle — ouvre sa fiche : coordonnées et cotes (points
  d'investigation), log, résultats de toutes les campagnes (eaux, sols, gaz
  du sol) comparés aux valeurs guides, niveaux d'eau, fichiers où il
  apparaît. Les noms sont rapprochés (« Pz 01 » = « PZ1 »), un échantillon
  de sol « S3 (0-1 m) » rattaché au sondage S3.
- **Vocabulaire** : un **échantillon** vient d'un résultat de laboratoire ;
  un **ouvrage** ou **point de prélèvement** est une réalité physique du site
  (piézomètre, sondage, piézair, vapor pin, point de prélèvement d'air…).
- **Échantillons et ouvrages** (`lib/dossier/association.ts`) : à l'import,
  chaque échantillon du laboratoire est associé à l'ouvrage ou au point de
  prélèvement dont il contient le nom, quelle que soit l'écriture (« PZ3-HE », « ERM_PZ03_260310 »,
  « AP20bis 980CW » → AP20bis, « S3-0,5-1 » → S3, « PA2 CM » → PA2). Entre
  plusieurs points possibles, celui du type que la matrice demande : un
  piézomètre pour les eaux, un sondage pour les sols, un point de
  prélèvement d'air pour l'air, un piézair pour les gaz du sol. Les points
  sont ceux des points d'investigation, complétés par les forages des logs
  (piézomètre s'ils sont crépinés). Le détail de chaque fichier (« Modifier »)
  montre « échantillon → point » et permet de corriger ; le choix est gardé
  dans le fichier de données et repris par la fiche ouvrage, les livrables
  et le modèle 3D.
- **Harmonisation des noms d'ouvrages** (`lib/dossier/harmonisation.ts`,
  `components/dossier/Harmonisation.tsx`) : un import de plusieurs campagnes
  d'un coup (export EQuIS, pile de rapports) écrit souvent un même ouvrage
  de plusieurs façons (« PZ1 », « Pz1 », « Pz9-20241217-J1-1200 » pour un
  essai de pompage) ou nomme un blanc d'après un ouvrage (« BlancTerrain
  Pz5 »). Les échantillons qu'aucun point du dossier ni aucun choix ne
  rattache sont alors proposés, dès le dépôt (et dans l'onglet Ouvrages tant
  qu'il en reste), sur un ouvrage lu dans leur nom : sa racine — lettres et
  numéro, « PZ 01 » = PZ1, suffixe collé gardé (« MW2D », « AP20bis ») ;
  date, heure, profondeur, code de campagne ou du laboratoire laissés de
  côté. Une même racine fait un seul ouvrage, nommé comme le dossier le
  nomme déjà (point, choix antérieur), sinon comme la plupart des
  échantillons l'écrivent. Blancs et doublons sont laissés sans ouvrage ; une
  lettre séparée après le nom (« PZ2-D ») est signalée. Chaque ligne se
  corrige ; « Appliquer » écrit les associations de tous les fichiers du
  dossier, et les ouvrages ainsi nommés rejoignent la liste des ouvrages du
  dossier (`referentiel`) : contrôles, fiches ouvrage, outils et modèle 3D
  les reprennent, et les campagnes déposées ensuite s'y rattachent.
- **Plusieurs échantillons d'un même ouvrage à plusieurs profondeurs** (les
  MW1 à MW6 d'un piézomètre ou d'un sondage, par exemple) : la profondeur
  est lue dans le nom de l'échantillon après celui de l'ouvrage — « MW1
  (4-4,5) », « MW1 0.5-1.0 m », « MW1_2-2,5 », « MW3 3 m », « MW3-2,5 » ; une
  date, un code du laboratoire ou un numéro d'ordre (« MW1-2 ») n'en est
  pas une. Une lettre après le nom de l'ouvrage (« MW2D », « MW2-D », « MW2
  0,5-1 D », « AP20 bis ») n'est jamais interprétée : elle peut désigner un
  autre ouvrage (profond — deep —, superficiel — shallow —, un second
  ouvrage…) ou un doublon. Si cet ouvrage (MW2D) est dans les points du
  dossier, l'échantillon s'y rattache ; sinon il est associé à MW2 mais
  « À confirmer » dans les contrôles (« Oui, MW2 », un autre ouvrage dans la
  liste, ou « Un autre ouvrage (MW2D) ? » pour l'ajouter aux points). Chaque échantillon est rattaché à l'ouvrage à sa profondeur : la
  fiche ouvrage montre le profil de haut en bas, la liste échantillon →
  ouvrage et les contrôles affichent la profondeur, et le **modèle 3D** place
  chaque échantillon sur le sondage ou le piézomètre à sa profondeur
  (`placerSurLesPoints` de `lib/modele3d/dossier.ts`, `rattacherSols` de
  `assemblage.ts`) — même sans log de forage, sur le point des points
  d'investigation ; un échantillon sans profondeur dans son nom prend celle
  de l'onglet Samples du log où il figure.
- **Contrôles des données du dossier** (vue d'ensemble, et onglet Ouvrages
  sous « Échantillons et ouvrages ») : toujours accessibles, en trois parties
  dépliables — « À regarder », « Échantillons associés à un ouvrage » (chaque
  association, automatique ou choisie, se change ou revient à
  l'automatique ; l'ouvrage ouvre sa fiche) et « Échantillons laissés sans
  ouvrage » (blancs, doublons, à rattacher plus tard).
- **Contrôles au dépôt** (`lib/dossier/controles.ts`) : échantillon dont le
  nom ne contient aucun ouvrage — avec le point le plus proche proposé
  (« Associer à PZ1 » en un clic, « Associer les inconnus à leur
  suggestion », ou une liste des points du bon type d'abord, ou « Aucun
  point » pour un blanc) —, échantillon associé à un point d'un autre type
  que la matrice (à confirmer), échantillons associés, unités d'une matrice
  sans rien de commun d'une campagne à l'autre (autre laboratoire ?), même
  fichier déposé deux fois sous deux noms. Affichés avec chaque dépôt et
  dans la vue d'ensemble. Les changements de limite de quantification ne
  sont pas contrôlés.
- **Réglages** (`reglages` de `dossier.json`) : métaux des sols sur / hors
  site, valeurs repères de l'air, début du titre et sous-titre des tableaux,
  ouvrages de référence amont. Repris par les livrables, la fiche ouvrage,
  Résultats labo et le modèle 3D (valeurs de comparaison des sols et des gaz
  du sol) dès qu'un dossier est ouvert (`lib/dossier/reglages.ts`) ; le
  choix des valeurs de comparaison fait dans Résultats labo est enregistré
  dans les réglages. Un outil utilisé à la volée garde ses propres choix.
- **Préparer les livrables** (détail d'une campagne, `lib/dossier/livrables.ts`) :
  le tableau de résultats de chaque matrice (eaux, sols, gaz du sol en
  µg/m³), mis en forme et comparé aux valeurs guides comme dans Résultats
  labo, rangé dans `exports/`. Les gaz du sol en masse par support restent à
  convertir dans Résultats labo.
- **Refaire** : chaque sortie ouverte depuis « Analyser et exporter » est
  retenue avec sa sélection (« toutes les campagnes » prend les nouvelles) ;
  un clic la refait avec les données du jour.
- **Journal et corbeille** : dépôts, modifications, exports et retraits
  (`journal/`, un petit fichier par événement) ; un fichier retiré va dans
  `corbeille/` et se remet d'un clic (le fichier lui-même reste dans
  `sources/`).
- **Nouveau dossier** : il s'ouvre sur sa page, qui demande d'abord
  l'adresse du site (les parcelles se choisissent ensuite dans l'Assistant
  Site Setting).
- **Déposer n'importe où** (`components/dossier/DepotGlobal.tsx`) : des
  fichiers lâchés hors d'une zone de dépôt sont reconnus ; l'application
  propose de les ranger dans le dossier ou de les ouvrir dans l'outil qui
  les lit.
- **Pages autonomes dans l'application** : Logs de forage, Création maillage
  et Données environnementales s'ouvrent dans l'application (routes
  `/logs-forage`, `/creation-maillage`, `/donnees-environnementales`, la page
  HTML dans un cadre) ; leurs fichiers déposés sont rangés dans le dossier
  comme les autres.
- **Dossier de démonstration** (accueil, `lib/dossier/demonstration.ts`) :
  un site fictif — logs, sols, six campagnes d'eaux, gaz du sol, points —
  écrit en fichiers et déposé dans un dossier gardé dans le navigateur
  (rien sur le disque). Le rouvrir le remet à neuf.

## Utilisation

- Le bandeau **Dossier**, sous l'en-tête (en encart en bas à droite sur les
  pages autonomes), donne le dossier ouvert (son nom mène à la page du
  dossier), l'état de l'enregistrement de l'outil affiché, et un menu :
  nouveau dossier, ouvrir un dossier, dossiers récents, fermer.
- **Nouveau dossier** : n° d'affaire et nom. La première fois, on choisit
  le dossier qui range les études (par exemple « OneDrive - ERM › Études ») ;
  il est retenu sur ce poste (`lireEmplacement`, `retenirEmplacement` dans
  `acces.ts`) et les dossiers suivants y sont créés directement, en
  sous-dossier « n° nom » (« Créer ailleurs… » pour un autre endroit). Un
  dossier vide tout juste créé dans la fenêtre de choix est utilisé tel quel.
  Le navigateur refuse les dossiers Documents, Bureau et Téléchargements
  eux-mêmes (pas leurs sous-dossiers). Choix annulé, dossier choisi qui est
  déjà un dossier d'étude : le menu le dit, en tête.
- **Ouvrir un dossier** : choisir le dossier ; un dossier sans `dossier.json`
  peut devenir un dossier d'étude, ses fichiers restent en place.
- **Dossiers récents** : ceux ouverts sur ce poste, aussi sur l'accueil.
  Après un redémarrage du navigateur, il redemande l'accès d'un clic (sauf
  « Autoriser à chaque visite »).
- **Votre nom ou vos initiales** : demandé une fois par poste, inscrit à chaque
  enregistrement pour que les collègues sachent qui a modifié quoi.

## Contenu du dossier

```
0712345 Usine X — Lyon/
  dossier.json            fiche : nom, n° d'affaire, site, réglages, sorties à refaire, dernière modification de chaque outil
  journal/                un petit fichier par dépôt, modification, export, retrait
  corbeille/              fichiers retirés des données, à remettre
  donnees/                un petit fichier par fichier déposé : type, matrice, date, campagne, ce qu'il reste à vérifier
  reseaux.json            un fichier par outil utilisé
  maillage.json
  points.json             points d'investigation : fichiers lus, systèmes choisis, points repris par les outils
  logs-forage.json
  resultats-labo.json
  suivi-temporel.json
  interpretation-pfas.json
  chromatogrammes.json
  modele-3d.json          fichiers déposés dans Modèle 3D, coordonnées saisies, formations, schéma conceptuel, réglages
  conformite-rejets.json
  verification-livrables.json
  sources/                fichiers déposés dans les outils, copiés tels quels
  exports/                classeurs, CSV, figures produits par les outils
```

- **Un fichier par outil, un fichier par donnée déposée** : deux personnes
  sur deux outils différents, ou qui déposent des fichiers en même temps,
  ne se gênent jamais.
- **Modèle 3D du site** lit les données du dossier (`donnees/` et
  `sources/`), les points d'investigation et les parcelles du site pour les
  réunir dans une même vue ; il n'enregistre que ce qui lui est propre.
- **Le site** est saisi une fois, dans l'Assistant Site Setting, et repris
  par Réseaux (point de recherche), Création maillage (parcelles, quand le
  maillage est vide) et Données environnementales (carte centrée, emprise
  dessinée).
- **Les points d'investigation** se chargent une fois, depuis le résumé du
  dossier (accueil) ou le bandeau (« Points d'investigation ») : voir
  [points-investigation.md](points-investigation.md). Ils sont repris par
  Réseaux (points sur la carte, réseau le plus proche de chacun), Suivi
  temporel (coordonnées et cote du repère des ouvrages) et Logs de forage
  (coordonnées et cote du terrain naturel), rapprochés par le nom (« PZ01 » =
  « Pz1 »). Un outil lit les points avec `usePointsDossier()` ; une page
  autonome avec `SirDossier.points()` et `SirDossier.indexerPoints()`.
- **sources/** : tout fichier choisi ou déposé dans une page pendant qu'un
  dossier est ouvert. Le même fichier déposé deux fois n'est copié qu'une
  fois ; un autre fichier de même nom est numéroté (« rapport (2).xlsx »).
- **exports/** : chaque téléchargement produit par un outil React y est aussi
  copié ; le même export refait remplace le précédent.
- Les fichiers sont du JSON lisible ; chacun porte un numéro de format (un
  dossier enregistré aujourd'hui s'ouvre avec les versions suivantes) et un
  numéro de révision.

## Enregistrement et travail à plusieurs

- Chaque modification est enregistrée une à deux secondes après. Rien n'est
  écrit quand l'état n'a pas changé : ouvrir un dossier ou un outil sans rien
  modifier n'écrit rien. Un outil vide ne crée pas de fichier.
- Avant d'écrire, l'outil vérifie que personne n'a enregistré le fichier
  depuis son ouverture. Si un collègue l'a fait, **rien n'est écrasé** : le
  bandeau propose « Prendre sa version » ou « Garder la mienne ».
- Toutes les 20 s et au retour sur l'onglet, l'outil regarde si une version
  plus récente est arrivée (synchronisation OneDrive) et propose de
  l'afficher.
- Un outil modifié par un collègue dans le quart d'heure écoulé est signalé :
  ce n'est pas de l'édition simultanée comme dans Word en ligne, la
  synchronisation OneDrive prend de quelques secondes à quelques minutes.
- Ouvrir un dossier alors que l'outil affiche déjà un autre travail : le
  bandeau demande lequel garder.
- Quitter la page avec une modification pas encore écrite : le navigateur
  demande confirmation.

## Ajouter un outil

Un outil React :

```tsx
const sauve = useMemo(() => ({ fichiers, reglages }), [fichiers, reglages])
useSynchroDossier({
  outil: 'mon-outil',          // nom du fichier : mon-outil.json (ne plus le changer)
  version: 1,                  // à incrémenter si la forme des données change, avec `migrer`
  etat: sauve,                 // mémoïsé : chaque nouvelle valeur est une modification
  estVide: fichiers.length === 0,
  appliquer: (d) => { setFichiers(d.fichiers); setReglages(d.reglages) },
})
```

puis une entrée dans `OUTILS_DOSSIER` (`lib/dossier/outils.ts`). Pour que
l'outil s'ouvre depuis « Analyser et exporter » avec les fichiers choisis :
une sortie dans `SORTIES` (`lib/dossier/sorties.ts`, avec ses conditions
dans `preparer`) et, dans la page,
`useTransmission('mon-outil', (t) => void charger(t.fichiers))`. Les dates,
`Set`, `Map`, tableaux typés et NaN sont conservés tels quels. N'enregistrer
que ce que l'utilisateur a saisi ou chargé, pas ce qui se recalcule, ni
l'état d'affichage (volets ouverts).

Une page autonome : `<script type="module" src="dossier.js"></script>` en fin
de page, puis `SirDossier.bandeau()` et `SirDossier.synchroniser({ outil,
version, lire, appliquer, estVide })`, dont on appelle `signaler()` à chaque
modification (voir `creation-maillage.html` et `logs-forage.html`).

## Limites

- Un dossier n'est pas verrouillé : deux personnes sur le même outil au même
  moment verront des conflits, sans perte (le choix leur revient).
- Chromatogrammes : l'image numérisée est conservée (PNG), mais pas le PDF
  d'origine ; pour changer de page, redéposer le PDF (il est dans `sources/`).
- Une page autonome ouverte seule (son adresse `.html`, hors de
  l'application) copie ses fichiers dans `sources/` sans les ranger :
  passez par l'application.
- Données environnementales publiques n'enregistre rien (exploration de
  données publiques) ; elle part du site du dossier.
- Si la configuration du poste interdit l'écriture sur le disque aux sites
  web (stratégie Edge/Chrome), l'ouverture d'un dossier échoue avec un
  message l'indiquant : à voir avec le service informatique.
