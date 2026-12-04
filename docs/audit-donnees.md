# Audit de la gestion des données — décembre 2026

Périmètre : conversion des unités, circulation des données d'un outil à
l'autre, cohérence des noms (ouvrages, échantillons, composés), lecture des
profondeurs. Chaque constat a été vérifié en exécutant les fonctions du code
sur des libellés réels de laboratoire et de terrain (pas seulement à la
lecture).

## État : corrigé (décembre 2026)

Les dix constats ont été corrigés ; chacun a son test de non-régression dans
`frontend/src/lib/coherence.test.ts`.

| # | Correction |
| --- | --- |
| 1 | Clé de composé = n° CAS (ou nom) + fraction (totale, dissoute, éluat), `fraction()` dans `resultats/guides.ts` ; la fusion de fichiers en tient compte |
| 2, 7, 9 | `lib/unites.ts` : un seul lecteur (masse sèche, Nm³, « litre », notes de bas de page, élément exprimé). « mg/l N » ne se convertit en « mg/l » que si le composé le permet (nitrates, nitrites, ammonium, phosphates). Résultats labo, Suivi, PFAS, nappe, rejets (eau) et modèle 3D l'utilisent ; les `?? 1` du modèle 3D sont remplacés par une série à part ou un calcul non fait, avec avertissement |
| 3 | `clesComposes()` : une ligne sans CAS prend le CAS que les autres fichiers donnent au même nom (Suivi) ; la fiche ouvrage réunit ces lignes |
| 4 | `cleOuvrage` défini une seule fois (`dossier/points.ts`) ; un séparateur entre deux nombres est gardé (`S1-1` ≠ `S11`) |
| 5 | Nappe : zéros de tête ignorés (`PZ1` = `PZ01`) |
| 6 | Le Suivi et Résultats labo rattachent les échantillons aux points du dossier avec `associer` ; « Analyser et exporter » transmet les rattachements choisis (Résultats labo, Suivi) et la date et le régime de chaque fichier (Suivi). PFAS et chromatogrammes lisent les échantillons un par un, sans regroupement par ouvrage : rien à transmettre |
| 8 | `lireProfondeur` retombe sur `profondeurDe` ; centimètres convertis ; seuil 100 m partout. Un nom avec un reste (doublon « D ») ne prend pas de profondeur, pour ne pas être confondu avec l'échantillon |
| 10 | Panache 3D : alerte quand la cote du repère manque |

Synonymes ajoutés : `HCT` / `Fraction C10-C40`, symbole de l'élément après
son nom (`Arsenic (As)`, `Chrome (Cr) total`), `Nitrates (NO3)`.

Effet sur les données déjà enregistrées : les clés changent pour les métaux
dissous, les éluats et les noms d'ouvrage du type « S1-1 ». Une exclusion ou
un rattachement saisi à la main sur ces séries dans le Suivi est à refaire.

## Constats (état avant correction)

| # | Constat | Gravité | Outils touchés |
| --- | --- | --- | --- |
| 1 | Fer total et fer dissous (même n° CAS) fusionnés en une seule série | **Haute** : valeur fausse sans alerte | Suivi temporel, fiche ouvrage |
| 2 | « mg/l N » lu comme « mg/l » : nitrates en azote fusionnés sans conversion (× 4,43) | **Haute** : valeur fausse sans alerte | Suivi, Résultats labo (fusion), Modèle 3D |
| 3 | Un même composé avec et sans n° CAS donne deux séries | Moyenne | Suivi temporel, fiche ouvrage |
| 4 | « S1-1 » (échantillon 1 du sondage S1) et « S11 » ont la même clé | Moyenne | Suivi, Résultats labo |
| 5 | Conditions de la nappe : « PZ1 » au labo n'est pas rattaché à la fiche « PZ01 » | Moyenne | Conditions de la nappe |
| 6 | Les corrections du dossier ne suivent pas les fichiers transmis aux outils | Moyenne | Suivi, Résultats labo, PFAS |
| 7 | Unité non comprise → facteur 1 sans avertissement | Moyenne | Modèle 3D (gaz du sol, délimitation) |
| 8 | Trois lecteurs de profondeur qui ne lisent pas les mêmes noms | Faible à moyenne | Résultats labo, Modèle 3D, Logs |
| 9 | Cinq lecteurs d'unités et six normalisations de noms d'ouvrage | Dette | Tous |
| 10 | Repère de mesure inconnu → pris égal au sol sans le dire | Faible | Modèle 3D |

Ce qui est sain : un seul analyseur des rapports de laboratoire
(`lib/resultats/parse.ts`) pour tous les outils ; clé des composés par n° CAS
d'abord ; fusion de fichiers d'une même campagne qui retombe sur le nom quand
un fichier n'a pas de CAS ; le modèle 3D sépare les résultats sur éluat ;
le dossier signale un changement d'unité d'une campagne à l'autre ;
l'association échantillon → ouvrage du dossier (`lib/dossier/association.ts`)
est la plus robuste du code (préfixes, suffixes « bis », doublons « D »,
dates et codes labo).

---

## 1. Conversion des unités

### Cinq lecteurs indépendants

| Fichier | Rôle | Utilisé par |
| --- | --- | --- |
| `lib/resultats/guides.ts` → `facteurUnite(de, vers)` | conversion générique | Résultats labo, Suivi, Modèle 3D, fiche ouvrage |
| `lib/resultats/parse.ts` → `facteurMicrogrammes` | premier caractère de l'unité (n → 0,001, m → 1000, sinon 1) | lecture des rapports |
| `lib/pfas/lecture.ts` → `facteurUnite(unite, matrice)` | vers ng/l ou µg/kg | PFAS |
| `lib/nappe/parametres.ts` → `convertir` | paramètres de terrain et ions | Conditions de la nappe |
| `lib/rejets/unites.ts` → `conversionEau / conversionAir` | arrêté du 2 février 1998 | Conformité des rejets |

Chacun a sa propre couverture. Résultats sur des libellés réels (vide = non
compris) :

| Unité écrite | guides (→ µg/l, mg/kg, µg/m³) | PFAS | Nappe (nitrates, mg/l) | Rejets |
| --- | --- | --- | --- | --- |
| `mg/kg MS` | 1 (mg/kg) | ✓ | | |
| `mg/kgMS` (sans espace) | **non compris** | ✓ | | |
| `µg/litre` | **non compris** | ✓ | | ✓ |
| `mg/Nm3`, `µg/Nm³` | **non compris** | | | ✓ |
| `mg N/l` | **non compris** | ✓ | ✓ × 4,43 | ✓ |
| `mg/l N` | **1000 (lu comme mg/l)** | ✓ | ✓ × 4,43 | ✓ |
| `ppmv` | non compris | | | selon la substance |

### Constat 2 — « mg/l N » converti comme « mg/l »

`facteurUnite('mg/l N', 'mg/l')` renvoie 1 : la mention de l'élément après
l'unité est ignorée. Si un laboratoire rend les nitrates « en N » à une
campagne et « en NO3 » à une autre, le Suivi temporel les met dans la même
série sans conversion : les valeurs en N sont 4,43 fois trop faibles. La nappe
et les rejets gèrent ce cas, pas le convertisseur commun.

### Constat 7 — Unité non comprise → facteur 1 en silence

- `lib/modele3d/assemblage.ts:281` : `facteurUnite(p.unite, 'µg/m³') ?? 1`. Si
  une source de gaz du sol est en µg/m³ et une autre en `ppbv` (canisters
  TO-15) ou `mg/Nm3`, et que la première fixe l'unité du paramètre, les
  valeurs de la seconde sont comparées comme des µg/m³.
- `lib/modele3d/delimitation.ts:383` et `modele.ts:961` : `?? 1` avant le
  calcul de la part de solubilité (phase pure).

Le Suivi et la fusion de Résultats labo font mieux : une unité non comprise
donne une série à part (`clé@unité`), sans mélange.

**Recommandation** : un seul module d'unités (`lib/unites.ts`) qui lit masse,
volume ou masse sèche, l'élément exprimé (N, NO3, F, C) et les conditions
normales (Nm³), avec un jeu de tests des libellés réels. Les cinq lecteurs
actuels l'appellent. Remplacer chaque `?? 1` par un avertissement visible.

---

## 2. Circulation des données entre outils

Le dossier transmet aux outils les **fichiers bruts**
(`lib/dossier/transmission.ts`), que chaque outil relit avec ses propres
règles. Le modèle 3D est le seul à lire directement les données du dossier.

### Constat 6 — Ce qui se perd au passage

| Saisi dans le dossier | Modèle 3D | Fiche ouvrage | Résultats labo | Suivi temporel | PFAS, chromato |
| --- | --- | --- | --- | --- | --- |
| Association échantillon → ouvrage corrigée à la main | ✓ | ✓ | ✗ (refaite automatiquement) | ✗ | ✗ |
| Date de campagne corrigée | ✓ | ✓ | ✓ | ✗ (relue dans le fichier) | ✗ |
| Régime hautes / basses eaux choisi | ✓ | ✓ | ✓ | ✗ (reproposé d'après le mois) | — |

Exemple : on rattache « ERM-S3bis » à S3 dans le dossier, puis « Analyser et
exporter » vers le Suivi temporel : le Suivi recrée un ouvrage « ERMS3BIS ».
Il faut refaire la correction dans l'outil (rattachements du Suivi), et elle
n'est pas renvoyée au dossier.

**Recommandation** : joindre à la transmission les métadonnées de chaque
fichier (`associations`, `date`, `regime`, `campagne`) et les appliquer à la
réception, comme Résultats labo le fait déjà pour la date et le régime
(`OptionsResultats`). Le Suivi reçoit aujourd'hui `options: null`.

---

## 3. Cohérence des noms

### Ouvrages : six normalisations

| Fonction | Règle | Utilisée par |
| --- | --- | --- |
| `dossier/controles.ts`, `dossier/points.ts`, `resultats/campagnes.ts` → `cleOuvrage` | trois **copies identiques** : majuscules, sans séparateurs, sans zéros de tête | dossier, Résultats labo, Suivi |
| `nappe/fiches.ts` → `cleOuvrage` | minuscules, sans « m », **garde les zéros de tête** | Conditions de la nappe |
| `localisations/synthese.ts` → `cleNom` | majuscules et espaces seulement | Points d'investigation |
| `modele3d/assemblage.ts` → `cleEchantillon` | garde le point décimal | Modèle 3D (sols) |
| `dossier/association.ts` → `associer` | reconnaissance du nom d'ouvrage dans le nom d'échantillon | dossier, Modèle 3D |
| `public/logs-forage.html` | sa propre règle (JavaScript à part) | Logs de forage |

Tests sur des noms réels :

| Échantillon | Clé commune | Clé nappe | Association du dossier |
| --- | --- | --- | --- |
| `PZ 01` | PZ1 | **pz01** | PZ1 |
| `PZ1-HE` | **PZ1HE** (ouvrage à part) | pz1he | PZ1 |
| `ERM_PZ03_260310` | **ERMPZ3260310** | ermpz03260310 | PZ3 |
| `S1-1` | **S11** | s11 | S1 |
| `S11` | **S11** | s11 | S11 |
| `MW2D` | MW2D | mw2d | MW2, suffixe D signalé |

**Constat 4** — `S1-1` et `S11` partagent la clé `S11` dans tous les outils
qui utilisent `cleOuvrage` sur le nom d'échantillon (Suivi temporel,
association des campagnes de Résultats labo). Le dossier, lui, les distingue.

**Constat 5** — Conditions de la nappe : le laboratoire écrit « PZ1 », la
fiche « PZ01 » → pas de rattachement automatique (`pz1` ≠ `pz01`) ; de même
« pz03 » au labo et « PZ3 » sur la fiche. Les paramètres de terrain manquent
jusqu'à une association manuelle.

**Recommandation** : une seule fonction (celle du dossier, `associer`) pour
passer d'un nom d'échantillon à un ouvrage, partout ; une seule
`cleOuvrage` exportée d'un module sans dépendance (pour les pages autonomes),
les copies supprimées ; la nappe alignée sur les zéros de tête.

### Composés

La clé d'une série est `cleCompose` (`lib/resultats/campagnes.ts:87`) : le n°
CAS s'il est valide, sinon `nom:` + nom normalisé (synonymes : PCE, TCE,
perchloroéthylène… bien reconnus).

**Constat 1 — Fer total et fer dissous fusionnés.** Ils ont le même CAS
(7439-89-6). Dans un rapport qui donne les deux, le Suivi temporel les met dans
la même série ; le second résultat est traité comme un doublon et la valeur la
plus forte est gardée (`lib/suivi/modele.ts:361`). La série « Fer dissous » peut
donc afficher le fer total, sans alerte. Même chose pour tous les métaux
(manganèse, arsenic…) analysés en total et sur filtrat. La nappe
(`nappe/parametres.ts`) et le modèle 3D (éluats) font bien la différence ;
`cleCompose` non.

**Constat 3 — Avec ou sans CAS, deux séries.** « Tétrachloroéthylène » avec
CAS → `127-18-4` ; sans CAS (tableau historique, autre laboratoire) →
`nom:tetrachloroethylene`. Le Suivi en fait deux séries. La fusion de
Résultats labo, elle, retombe sur le nom quand un des deux n'a pas de CAS : la
même règle devrait s'appliquer partout.

Autres noms non rapprochés (pas de valeur de comparaison trouvée, ou séries
séparées) : `Arsenic (As)` sans CAS ; `HCT C10-C40`, `Fraction C10-C40` et
`Hydrocarbures C10-C40` ; `Nitrates (NO3)`.

**Recommandation** : clé de composé = CAS **+ fraction** (totale, dissoute,
éluat) ; table CAS ↔ nom normalisé pour relier une série avec et sans CAS ;
synonymes ajoutés pour les indices hydrocarbures et les symboles d'éléments
entre parenthèses.

---

## 4. Profondeurs

### Trois lecteurs de la profondeur dans le nom d'échantillon

| Échantillon | Dossier (`profondeurDe`) | Résultats labo et 3D (`lireProfondeur`) |
| --- | --- | --- |
| `S1 (0,5-1 m)`, `S1_2-2,5`, `S3-0,5-1` | ✓ | ✓ |
| `S3 3 m` | 3 m | **non lu** |
| `S1 1.5` | 1,5 m | **non lu** |
| `MW2 (4-4,5) D` (doublon) | 4–4,5 m | **non lu** |
| `S1 (150-200 cm)` | non lu | non lu |
| `S1 (150-200)` sans unité | refusé (> 100) | **lu 150–200 m** (seuil à 200) |

La page Logs de forage a un troisième lecteur, en JavaScript à part, avec un
rapprochement par profondeur en plus.

Conséquence : un même échantillon peut avoir une profondeur dans le dossier et
dans la fiche ouvrage, mais pas dans le tableau de Résultats labo ni dans le
modèle 3D (qui prend `lireProfondeur`).

**Recommandation** : garder `profondeurDe` (le plus complet), le faire lire
les centimètres, l'utiliser dans Résultats labo et le modèle 3D, et aligner le
seuil de vraisemblance.

### Référence des profondeurs

Les conventions sont claires et respectées : logs et échantillons de sol sous
le sol ; niveaux d'eau, pompe et crépine des fiches sous le repère (tête de
tubage) ; charge = cote du repère − niveau.

**Constat 10** — `lib/modele3d/panache3d.ts:163` : sans cote de repère, le
repère est pris égal au sol (`?? sol`), sans le signaler. L'écart vaut la
hauteur hors sol du tube (souvent 0,5 à 1 m, négative pour une tête
affleurante) et décale la profondeur de prélèvement dans le panache en volume.
Ailleurs (`hydrogeologie.ts:372`), une cote de repère manquante donne
« pas de charge » : la règle n'est pas la même.

---

## Ordre de correction proposé

1. **Fractions totale / dissoute** dans la clé des composés (constat 1) et
   **élément exprimé** dans les unités (constat 2) : ce sont les deux cas
   où une valeur fausse s'affiche sans alerte.
2. **Module d'unités unique** avec tests, et suppression des `?? 1`
   (constats 7 et 9).
3. **Une seule association échantillon → ouvrage** et **un seul lecteur de
   profondeur**, ceux du dossier (constats 4, 5 et 8).
4. **Transmission des corrections du dossier** aux outils (constat 6).
5. CAS ↔ nom pour relier les séries (constat 3), et alerte sur le repère
   manquant (constat 10).

---

## 5. Campagnes (vérification complémentaire)

### Deux définitions de la campagne

| Où | Règle | Utilisée par |
| --- | --- | --- |
| `dossier/donnees.ts` → `campagneDe` | fichiers datés **enchaînés** tant que l'écart avec le précédent est ≤ 20 jours, **toutes matrices confondues** ; nommée d'après le mois de sa première date ; deux groupes du même mois fusionnent ; un choix manuel l'emporte | Dossier, Résultats labo (via « Analyser et exporter »), fiche ouvrage |
| `suivi/modele.ts` → `placerLots` | chaque fichier rejoint la campagne la plus proche dont la **date de début** est à ≤ 20 jours, **eaux seules**, dans l'ordre où les fichiers arrivent | Suivi temporel, **modèle 3D** (même quand il lit le dossier) |

Mêmes fichiers, regroupements obtenus (eaux souterraines) :

| Calendrier | Dossier | Suivi et modèle 3D |
| --- | --- | --- |
| A. Suivi tous les 14 jours : 1/3, 15/3, 29/3, 12/4 | 1 campagne (mars) | 2 campagnes (1/3 et 29/3) |
| B. Les mêmes fichiers déposés dans l'ordre 29/3, 15/3, 1/3, 12/4 | 1 campagne | 2 campagnes, **mais pas les mêmes** (1/3 et 12/4) : le résultat dépend de l'ordre de dépôt |
| C. Deux tournées d'eaux dans le mois : 2/3 et 28/3 | 1 campagne (mars) | 2 campagnes |
| D. Eaux 1/3, sols 18/3, eaux 5/4 | 1 campagne : les sols font le pont | 2 campagnes |
| E. À cheval sur deux mois : 28/3 et 3/4 | 1 campagne (mars) | 1 campagne |

Conséquences :

- **Un même dossier n'a pas le même nombre de campagnes** selon l'outil : le Suivi
  et le modèle 3D peuvent en compter plus que le dossier (cas A, C, D). Les tendances (Mann-Kendall), la frise du 3D et l'évolution du panache se
  calculent alors sur d'autres regroupements que ceux du dossier.
- **Un fichier déplacé à la main** vers une autre campagne dans le dossier est
  respecté par Résultats labo et la fiche ouvrage, mais **ignoré par le modèle 3D
  et le Suivi**. Dans le 3D, la campagne du dossier sert seulement d'étiquette
  dans les messages (`modele3d/dossier.ts:265`, `prefixe`).
- **Le résultat du Suivi dépend de l'ordre de dépôt des fichiers** (cas B).
- **Côté dossier, l'enchaînement n'a pas de limite** : un suivi hebdomadaire
  sur trois mois devient une seule campagne, nommée d'après le premier mois.

### Régime hautes eaux / basses eaux

| Où | Règle quand l'utilisateur ne l'a pas saisi |
| --- | --- |
| Dossier, Résultats labo, fiche ouvrage | d'après le mois (décembre à mai : hautes eaux) |
| Suivi temporel, modèle 3D | d'après les **niveaux d'eau** quand il y en a au moins 4 par ouvrage, sinon d'après le mois |

Une même campagne peut donc s'afficher « hautes eaux (proposé) » dans le
dossier et « BE, d'après les niveaux » dans le Suivi et le modèle 3D.

### Ce qui est cohérent

- Résultats labo reçoit du dossier une campagne principale et les campagnes
  antérieures selon le regroupement du dossier, avec leur date et leur régime.
- La fiche ouvrage titre ses colonnes avec la campagne du dossier.
- La date d'une campagne est partout la première date de prélèvement.

### État : corrigé

- **Le dossier fait référence** : « Analyser et exporter » transmet au Suivi
  la campagne de chaque fichier, et le modèle 3D lisant le dossier donne à
  chaque fichier d'eaux la campagne du dossier ; un fichier déplacé à la main
  est donc respecté partout.
- **Une seule règle** (`rejoint`, `dossier/donnees.ts`) : écart ≤ 20 jours
  avec le précédent et 31 jours au plus du début à la fin, appliquée par
  `campagneDe` et par `placerLots` après **tri par date** ; deux groupes du
  même mois restent réunis. Les cas A à E donnent le même regroupement dans
  le dossier, le Suivi et le 3D ; le cas B ne dépend plus de l'ordre de dépôt.
  Seule différence restante : le dossier regroupe toutes matrices, le Suivi
  et le 3D ne voient que les eaux (cas D hors dossier : 2 campagnes).
- **Régime** : partout celui saisi, sinon d'après le mois ; les niveaux d'eau
  ne donnent plus qu'une suggestion affichée à côté dans le Suivi.
- Tests : `lib/coherence.test.ts`.

### Correction proposée (pour mémoire)

1. **Le dossier fait référence.** Quand il est ouvert, le modèle 3D et le Suivi
   prennent les campagnes du dossier (identifiant, fichiers, régime) au lieu de
   les recalculer : « Analyser et exporter » transmet la campagne de chaque
   fichier, et le 3D crée une campagne par campagne du dossier.
2. **Une seule règle de regroupement** pour les fichiers déposés hors dossier,
   la même dans les deux modules, **triée par date** avant d'être appliquée,
   pour que le résultat ne dépende plus de l'ordre de dépôt.
3. **Une limite à l'enchaînement** (par exemple 31 jours entre la première et
   la dernière date), au-delà de laquelle une nouvelle campagne commence.
4. **Le régime déduit des niveaux** calculé en un seul endroit et repris par
   le dossier, ou affiché partout comme une simple suggestion.
