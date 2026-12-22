# Suivi temporel

Page : `frontend/src/pages/SuiviTemporel.tsx` — catégorie **3. Résultats
d'analyses et interprétation**. Code : `frontend/src/lib/suivi/`,
composants `frontend/src/components/suivi/`.

Analyse dans le temps des résultats de surveillance des eaux souterraines,
ouvrage par ouvrage et composé par composé, pour le bilan quadriennal
(NF X31-620-2, prestation BQ).

## Données d'entrée

Les fichiers sont déposés en vrac et reconnus par leur contenu
(`import.ts`) :

- **rapports du laboratoire** : lus par `lib/resultats/parse.ts` ; la date
  de prélèvement est lue sur la ligne « Date de prélèvement » du rapport,
  sous chaque échantillon (jamais la date de réception ou d'analyse), sinon
  dans le nom du fichier (`dates.ts`) ;
- **fiches de prélèvement** (`lib/nappe/fiches.ts`) : date, niveau statique
  initial, cote du repère quand elle est donnée, paramètres de fin de purge
  (pH, redox, oxygène, conductivité, température) ;
- **export EQuIS multi-campagnes** (`lib/resultats/edd.ts`, voir
  [Résultats labo](resultats-labo.md#lecture-du-fichier-du-laboratoire)) :
  chaque campagne d'eaux souterraines du fichier devient un lot daté ; les
  lots d'autres matrices sont signalés et laissés de côté ;
- **tableau historique** au format du modèle téléchargeable (onglets
  Résultats, Ouvrages, Niveaux, colonnes reconnues par leur en-tête), ou
  l'onglet « Données consolidées » d'un export précédent (`historique.ts`).

Un jeu d'exemple fictif (`exemple.ts`) permet d'essayer l'outil.

## Base consolidée

`modele.ts` :

- campagnes : même règle que le dossier — fichiers triés par date, réunis
  à moins de 20 jours d'intervalle sur 31 jours au plus (ou dans le même
  mois) ; un fichier envoyé depuis un dossier garde la campagne qu'il y a
  reçue ; date et régime corrigeables, un fichier déplaçable d'une campagne
  à l'autre ;
- ouvrages : rapprochés par leur nom (« PZ 01 » = « pz-1 » ; sans point du
  dossier, par la racine du nom : « Pz9-20241217-J1-1200 » = PZ9, mais
  « PZ1-D » ou « MW1 (5-9 m) » restent à part, `cleOuvrageHarmonisee`), rattachement
  manuel possible, blancs et doublons écartés ; position amont / au droit /
  aval proposée d'après le nom, le tableau historique ou les cotes ;
- composés : par n° CAS, sinon par nom, ramenés à l'unité de leur plus
  ancien résultat ; sommes COHV, BTEX, 16 HAP et C10–C40 recalculées ;
- niveaux : cote NGF = cote du repère − niveau statique ; sans cote du
  repère, la profondeur seule (chaque ouvrage lu pour lui-même) ; régime
  hautes / basses eaux : celui saisi, sinon d'après le mois, comme dans le
  dossier ; les niveaux mesurés n'en donnent qu'une suggestion affichée à
  côté.

## Analyse

Par série ouvrage × composé, sur la période analysée (`analyse.ts`,
`stats.ts`) :

- test de Mann-Kendall (loi exacte de S pour 10 résultats au plus sans
  ex aequo, approximation normale avec correction de continuité sinon),
  pente de Theil-Sen et intervalle de Gilbert (1987), Kendall saisonnier
  HE / BE, rupture de Pettitt, lissage LOWESS ;
- classes de tendance d'après MAROS (AFCEE, 2004), seuil de signification
  réglable ;
- résultats < LQ : censure à la LQ la plus élevée (par défaut), LQ (HYPE,
  BRGM) ou LQ/2 (directive 2009/90/CE) ; moyennes à LQ/2 ;
- demi-vie apparente et horizon d'atteinte de la valeur de référence
  (projection indicative), résultats atypiques.

À l'échelle du réseau : faits marquants classés, par famille de composés
(dix au plus par niveau), déchloration des chloroéthènes (parts molaires,
chlore moyen, total en moles, blocage au stade DCE), piézométrie (battement, sens
d'écoulement et gradient par campagne quand les cotes NGF et les
coordonnées sont connues). La comparaison amont / aval n'a plus de section
à elle ; elle sert encore aux faits marquants et à la grille.

## Influence des hautes et basses eaux

`saison.ts`, par série ouvrage × composé quantifiée à moitié au moins, sur le
logarithme des concentrations :

- la tendance de Theil-Sen est retirée quand la série en a une : sans cela,
  une baisse des teneurs pendant une baisse de la nappe passe pour un lien ;
- hautes contre basses eaux : test de Mann-Whitney (loi exacte sans ex aequo
  jusqu'à 30 résultats), facteur de Hodges-Lehmann, 3 résultats par régime ;
- niveau mesuré à la même campagne : tau de Kendall, 6 campagnes ;
- influence nette à p ≤ α, à confirmer à p ≤ 2α, et d'un facteur 1,2 au moins
  (`FACTEUR_NOTABLE`, seuil propre à l'outil) ; les deux lectures en sens
  contraire sont signalées comme telles.

En sont tirés : la saison à garder dans le programme ; les derniers résultats
conformes qui pourraient dépasser la valeur de référence dans l'autre régime ;
les tendances qui ne tiennent plus au Kendall saisonnier ; les ouvrages dont
les campagnes « hautes eaux » n'ont pas les niveaux les plus hauts, ou
prélevés dans un seul régime.

## Lecture à l'écran

- fichiers chargés repliés, avec le nombre d'avertissements ;
- matrice des tendances : une ligne par famille, à déplier par composé ;
  hausse, baisse, stable ou rien, et le dépassement de la valeur de
  référence en rouge ;
- fiches par ouvrage : choix de la famille ; tableau des tendances : choix
  des composés et des ouvrages ;
- dégradation des COHV : tableau d'ensemble (mélange au début et à la fin de
  la période, lecture en une phrase), triable par colonne, puis le graphique d'un ouvrage au clic ;
- grille du guide : seuls les points non satisfaits au départ, les autres
  statuts à la demande.

Ces choix sont enregistrés avec le dossier.

## Pistes pour le programme de surveillance

Adapter, c'est supprimer une famille de composés, sur tous les ouvrages ou
une grande partie d'entre eux, ou supprimer un ouvrage (`pistesSurveillance`) :

- **famille** : jugée ouvrage par ouvrage ; elle peut quitter ceux où elle
  n'est jamais quantifiée, ou stable ou en baisse et toujours sous la valeur
  de référence. Il en faut les deux tiers au moins, hors amont, et deux
  (`PART_FAMILLE`, seuil propre à l'outil) ; elle reste alors sur les
  ouvrages nommés, et à l'amont pour comparaison ;
- **ouvrage** : envisageable quand tous ses composés sont stables ou en
  baisse et sous la valeur de référence ; à confirmer quand un composé ne
  remplit qu'une des deux conditions ; à conserver quand un composé n'en
  remplit aucune ;
- à confirmer aussi : moins de 4 campagnes ou de 2 ans, valeur de référence
  manquante, ouvrage redondant avec un voisin ;
- l'ouvrage amont et deux ouvrages à l'aval sont toujours conservés.

## Guide « Évolution et arrêt de la surveillance des eaux souterraines »

Grille de lecture des étapes 2 à 4 du guide BRGM/INERIS (décembre 2022), chaque critère cité avec sa page :
réseau résiduel de 3 ouvrages (5 si le sens d'écoulement varie), ouvrage
amont et substance au-dessus d'un critère de gestion jamais abandonnés,
produits de dégradation, physico-chimie, LQ, piézométrie en m NGF, flux
continu d'amont en aval, baisse concomitante d'une nappe basse, effet
rebond après l'arrêt d'un traitement (date saisie dans les réglages).

Seuils propres à l'outil, le guide étant qualitatif sur ces points :
facteur 2 entre amont et aval, tau de Kendall ≥ 0,6 et médianes à un
facteur 2 près pour juger deux ouvrages redondants, nappe parmi le
cinquième le plus bas de ses niveaux, 3 campagnes au moins après un
traitement.

## Graphiques et exports

Les graphiques sont produits en SVG (`graphique.ts`, `figures.ts`), les
mêmes à l'écran et dans les exports (`export.ts`) :

- classeur Excel : synthèse et faits marquants, grille du guide 2022,
  tendances de toutes les séries, matrice colorée, chroniques par ouvrage et
  par composé, graphiques intégrés, piézométrie et écoulement,
  influence des hautes et basses eaux,
  déchloration, pistes, données consolidées ;
- archive des graphiques en PNG et SVG ;
- données consolidées seules, rechargeables pour le bilan suivant.

## Tests

`stats.test.ts` (cas calculés à la main), `dates.test.ts`,
`analyse.test.ts` (évolutions connues du jeu d'exemple, pistes, grille).
