# Modèle 3D du site

Page : `frontend/src/pages/Modele3D.tsx` — catégorie **4. Synthèse et
modèle conceptuel**. Calculs : `frontend/src/lib/modele3d/` (exécutés dans
un Web Worker, `worker.ts`), scène 3D (three.js) et panneaux :
`frontend/src/components/modele3d/`.

Les logs de forage, la géologie, les eaux souterraines, les sols et les gaz
du sol réunis dans une même vue en trois dimensions, pour lire le site comme
un tout et en tirer le schéma conceptuel : formations géologiques continues
dans les parcelles du site, nappe krigée et sens d'écoulement à chaque date,
panache et son évolution, terres par filière d'évacuation, sources, voies de
transfert et cibles. On choisit ce qu'on affiche, on coupe le modèle, on
compare deux dates.

## Données d'entrée

**Depuis le dossier d'étude** (`dossier.ts`) : le modèle relit, sans les
modifier, les fichiers des autres outils du dossier ouvert, et les relit au
retour sur l'onglet (les logs ou le suivi ont pu changer dans un autre
onglet) :

- `logs-forage.json` (Logs de forage) : têtes de forage, lithologie,
  équipement, PID, observations organoleptiques (onglet Comments), niveau
  d'eau à la foration, échantillons et résultats rattachés ;
- `suivi-temporel.json` (Suivi temporel) : toutes les campagnes telles que
  regroupées, datées et corrigées (rattachements, coordonnées et cotes des
  ouvrages, valeurs de comparaison saisies), fiches de prélèvement comprises ;
- `resultats-labo.json` (Résultats labo) : sols (rattachés aux forages par
  le nom des échantillons), eaux souterraines avec les campagnes comparées
  et les fiches de Conditions de la nappe, gaz du sol (concentrations
  calculées avec le volume prélevé saisi là-bas, zone de mesure) ;
- `points.json` (Points d'investigation) : coordonnées en Lambert 93, cote
  du terrain et cote du repère des points, rapprochés par le nom (« PZ01 »
  = « Pz1 »), là où les logs et le suivi n'en donnent pas ; les repères
  passent par le code de Suivi temporel (niveaux d'eau en profondeur
  convertis en cotes), comme dans Suivi temporel ;
- `dossier.json` : les **parcelles du site** (Assistant Site Setting).

**Fichiers déposés** : classeur de saisie des logs (`logs.ts`, Comments
compris), rapports du laboratoire sur sols, eaux ou gaz du sol (en µg/m³),
fiches de prélèvement, tableau historique. Un exemple fictif (`exemple.ts`) :
les cinq ouvrages de Suivi temporel avec leurs logs, huit sondages au pack
ISDI complet, trois piézairs, la parcelle du site.

**Niveaux d'eau des fiches de prélèvement** : lus comme Suivi temporel les
lit (`lib/nappe/fiches.ts`) ; cote piézométrique = cote du repère − niveau
statique. Une fiche à moins d'un mois d'une campagne d'analyses s'y
rattache ; les autres forment leurs propres étapes dans la frise.

## Coordonnées et cotes

`coordonnees.ts` : Lambert 93, coniques conformes CC42 à CC50 et GPS
(longitude, latitude, reconnues même inversées) sont reconnus par leurs
ordres de grandeur, ou choisis, et convertis en Lambert 93 (projections
coniques conformes de Lambert sur RGF93, notes IGN NT/G 71). Tableau
« Points, coordonnées et cotes » : chaque coordonnée et chaque cote du sol
peut être saisie dans l'outil (enregistrée dans le dossier, le classeur des
logs n'est pas modifié). Coordonnées : saisies, sinon celles des fichiers,
sinon celles des points d'investigation du dossier (pas avec des fichiers
en repère local, sans lien avec le Lambert 93). Cote du sol : saisie,
sinon celle du log, sinon celle des points d'investigation, sinon le MNT
IGN recalé sur les forages, sinon la cote du repère.

**Relief** (`ign.ts`, `lidar.ts`) : le MNT du **LiDAR HD** de l'IGN
(modèle numérique de terrain, 50 cm), lu en valeurs brutes sur le WMS-R de
la Géoplateforme (couche
`IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93`, format
`image/x-bil;bits=32` : un flottant 32 bits par pixel, lignes du nord au
sud, −9999 sans donnée), environ 256 pixels de côté sur l'emprise ; quand il
couvre moins de 90 % de l'emprise, le RGE ALTI® (service d'altimétrie,
grille de 14 × 14 points). La source retenue est dite dans le résumé du
modèle.

**Cotes NGF ou profondeurs** (`verticale.ts`) : boutons « Hauteurs » de la
barre de la vue. En profondeur, chaque hauteur est lue sous le sol au même
endroit : graduations du cadre comptées depuis le sol du coin sud-ouest où
elles sont dressées (« 0 m (sol) », 2 m, 4 m…, repère sur le sol), niveaux
d'eau, blocs et formations au survol et dans les fiches, forage virtuel,
tableau des eaux, coupe horizontale (sous le sol moyen des forages, avec sa
cote) ; la cote NGF suit entre parenthèses dans les fiches. Les isopièzes
restent des cotes (« 52 m NGF »). Un modèle sans aucune cote est lu en
profondeur quel que soit le choix.

**Échantillons d'eau et ouvrages** (`rattachements.ts`, section sous la
vue) : chaque ouvrage du suivi des eaux, ses échantillons et s'il a des
coordonnées (ceux qui n'en ont pas d'abord, placés hors modèle). Un
ouvrage se rattache à un ouvrage ou forage du modèle qui a des coordonnées,
ou à un point d'investigation du dossier ; un ouvrage dont le nom commence
par celui d'un ouvrage placé suivi d'autre chose qu'un chiffre (« PZ1 bis »
→ PZ1), ou qui n'en diffère que d'une lettre au même numéro, est proposé.
Le rattachement passe par ceux de Suivi temporel
(`Corrections.rattachements`, composés : un échantillon que Suivi temporel
envoie vers un ouvrage rattaché ici va jusqu'au point, les chaînes sont
suivies) avant que le suivi soit réuni : résultats et niveaux d'eau suivent
l'ouvrage, qui prend les coordonnées, les cotes et le log du point. Deux
échantillons d'une même campagne au même ouvrage : le plus élevé est
retenu (règle de Suivi temporel). Propre au modèle, annulable.

## Géologie

`formations.ts`, représentation par défaut : **formations continues**.

- Les mots-clés des logs sont regroupés en formations ordonnées de la
  surface vers le bas. Proposition : une formation par lithologie
  principale, ordonnées par la profondeur médiane de leur toit ; une
  lithologie toujours encadrée par une même autre (« argile » dans
  « sable ») en est une lentille et la rejoint. Section « Formations
  géologiques » : renommer, recolorer, réordonner, fusionner, réaffecter
  chaque mot-clé.
- Le contact entre deux formations est lu dans chaque forage (en
  descendant, une couche ne remonte jamais l'ordre) et interpolé ; un forage
  arrêté au-dessus d'un contact contraint la surface à passer sous son fond.
  Chaque formation remplit l'espace entre son toit et son mur ; volume de
  chacune.
- **Limitée aux parcelles du site** quand le dossier les donne (sinon entre
  les forages et à 1,5 espacement médian au-delà). Base du modèle : fond des
  forages les plus profonds.
- Vue éclatée (écart entre formations), coupes avec faces de coupe.

Représentation **en blocs** en option (lithologie dominante des forages
voisins à la même cote) : elle montre les lentilles.

## Interpolation

`krigeage.ts` : tendance plane des moindres carrés, puis **krigeage
ordinaire des résidus** ; variogramme expérimental ajusté (pépite, modèle
sphérique ou exponentiel, moindres carrés pondérés par le nombre de paires ;
sous 6 points, variogramme par défaut) ; écart-type de krigeage
(incertitude) ; **validation croisée** (chaque point estimé sans lui, écart
quadratique moyen). Inverse distance en option. Références : Matheron
(1962), Goovaerts (1997), Chilès et Delfiner (2012).

## Eaux souterraines

- **Nappe** à chaque date (campagne, tournée de niveaux, foration), krigée,
  plafonnée au sol ; **isopièzes** ; sens d'écoulement et gradient du plan
  des ouvrages ; option de coloration par l'incertitude du krigeage ;
  **cours d'eau comme limites** en option (cote du relief au droit du cours
  d'eau moins une valeur à régler — une approximation).
- **Panache** du composé choisi, coloré sur la nappe contre la valeur de
  comparaison de Suivi temporel ; validation croisée affichée.
- **Tendances** de Suivi temporel sur chaque ouvrage (classes MAROS,
  pente de Sen) : étiquettes, fiches, tableau.
- **Évolution du panache** (`evolutionPanache`) : à chaque campagne, surface
  au-dessus de la valeur de comparaison, masse dissoute indicative
  (C × porosité × épaisseur × surface, hypothèses réglables), concentration
  maximale ; tendance de Mann-Kendall ; graphiques et tableau.
- **Comparaison de deux dates** : écart de niveau (bleu en hausse, brun en
  baisse) ou rapport des concentrations (÷ 10 vert à × 10 rouge), sur la
  surface et les étiquettes.

## Concentrations dans la nappe sur la parcelle

`parcelle.ts`, `CartesParcelle.tsx` (section sous la vue, calcul dans le
Web Worker) : une carte par composé des concentrations interpolées sur la
parcelle choisie (une des parcelles du site du dossier, ou toutes ; sinon
l'emprise du site, les parcelles d'une source, ou à défaut les abords des
ouvrages), à la campagne de la frise.

- Même champ que le panache de la vue 3D (krigeage du logarithme des
  concentrations, la moitié de la LQ pour un résultat non quantifié, étiré
  dans le sens de l'écoulement et limité à l'aquifère selon les réglages de
  la délimitation), lu sur une grille propre à la parcelle (160 mailles sur
  son grand côté) plutôt que sur la grille du sol du modèle.
- Rien n'est estimé au-delà de la portée des ouvrages (entre eux et à moins
  d'une portée, comme la vue 3D) ni hors de l'aquifère : en gris clair.
- Couleurs des classes de la vue contre la valeur de comparaison (sans
  valeur : de la plus faible à la plus forte mesurée) ; isoconcentrations à
  la moitié de la valeur (tirets), à la valeur (trait épais) et à dix fois
  la valeur (sans valeur : les puissances de dix) ; ouvrages de la campagne
  sur la parcelle et à moins d'une demi-parcelle autour, avec leur résultat ;
  nord et échelle graphique.
- Surfaces : de la parcelle, estimée, au-dessus de la valeur de comparaison
  (et sa part de la surface estimée) ; concentrations estimées extrêmes.
- Composés : celui de l'onglet Eaux, puis ceux qui dépassent leur valeur de
  comparaison à un ouvrage à cette campagne, le plus fort rapport d'abord
  (quatre au plus), ou ceux cochés. Image PNG de chaque carte (titre,
  nord, échelle compris).

## Délimitation du panache

`delimitation.ts` : le panache est-il délimité par les ouvrages ? Pour le
composé choisi, à la campagne affichée dans la frise, contre la valeur de
comparaison de Suivi temporel (section « Délimitation du panache » sous la
vue, calcul dans le Web Worker).

- **Fermeture, ouvrage par ouvrage** : autour de chaque ouvrage au-dessus de
  la valeur, quatre quadrants de 90° orientés sur l'écoulement de la date
  (sinon de la dernière campagne, sinon sur le nord) : aval, côté droit et
  côté gauche en regardant vers l'aval, amont. Un côté est fermé quand son
  quadrant contient un ouvrage sous la valeur : nettement (moins de la
  moitié de la valeur, ou non quantifié avec une LQ au plus égale à la
  moitié), ou de justesse (entre la moitié et la valeur). Un ouvrage non
  quantifié avec une LQ au-dessus de la valeur ne ferme rien (signalé). Pour
  chaque côté : délimité, de justesse ou non délimité, les ouvrages du front
  (au-dessus de la valeur, sans autre ouvrage au-dessus de la valeur
  au-delà) et l'ouvrage qui ferme le plus proche. Un quadrant est convexe :
  les témoins des ouvrages situés plus loin sont aussi ceux de l'ouvrage.
- **Probabilité de dépassement** à chaque nœud, d'après le krigeage du
  logarithme des concentrations, l'erreur supposée gaussienne :
  P = 1 − Φ((log10 valeur − m) / σ) (Goovaerts, 1997, chapitre 7). Surfaces
  où P ≥ 50 % et P ≥ 90 %, et surface au classement douteux
  Σ min(P, 1 − P) × maille. Option « Colorer la nappe selon la probabilité
  de dépasser la valeur de comparaison » (onglet Eaux : vert sûrement en
  dessous, gris douteux, rouge sûrement au-dessus) ; probabilité au forage
  virtuel.
- **Emplacements proposés** (0 à 5, 3 par défaut) : d'abord un au-delà du
  front de chaque côté ouvert, dans l'axe de ce côté, là où le modèle situe
  la fin du panache (probabilité de dépassement de 25 % au plus), sinon au
  bout de la portée de l'interpolation (le modèle ne lit pas plus loin : le
  panache peut continuer) ; puis là où le classement au-dessus ou
  au-dessous de la valeur est le plus douteux, la variance de krigeage
  recalculée avec chaque ouvrage ajouté (elle ne dépend que des positions ;
  Ranjan, Bingham et Michailidis, 2008 ; Bect et al., 2012). Pour chacun :
  coordonnées, position par rapport à l'ouvrage le plus proche, probabilité
  de dépassement et concentration estimées, profondeur de l'eau estimée,
  sur le site ou non, surface douteuse restante. Tubes violets N1, N2… dans
  la vue, fiche au clic, export CSV.
- **Géologie et comportement du polluant** (`hydrogeologie.ts`,
  `comportement.ts`), d'après les guides du BRGM : D. Hubé et al., « Guide
  polluants et comportement des polluants dans le milieu souterrain »,
  BRGM/RP-74064-FR (version 3 du 2 décembre 2024), et B. Lemière et al.,
  « Guide sur le comportement des polluants dans les sols et les nappes »,
  Documents du BRGM 300 (nouvelle édition 2008, BRGM/RP-50662-FR).
  - *Composé* : masse volumique, solubilité, log Kow et constante de Henry
    des tableaux 9 (BTEX, p. 132) et 13 (COHV, p. 148) du guide de 2024 ;
    famille, phase (plus dense que l'eau : DNAPL, plus légère : LNAPL),
    gamme de log Koc et stabilité des tableaux par famille du guide de 2008
    (p. 29-30). Un composé qui bout sous 20 °C (chlorure de vinyle) ne forme
    pas de phase. Sans n° CAS connu, la famille est lue dans le nom.
  - *Aquifère* : les formations où sont crépinés les ouvrages analysés
    (longueur crépinée lue dans le log de chacun), la plus chargée et ses
    voisines d'au moins un quart de son poids ; le mur est la formation
    au-dessous. Toit et mur en tout point d'après les formations continues.
  - *Fermeture* : un ouvrage crépiné hors de l'aquifère est écarté ; pour
    un composé plus dense que l'eau, une crépine arrêtée à plus d'un mètre
    au-dessus du mur, ou un forage arrêté dans l'aquifère, ne ferme que
    sous réserve (le panache se tient à la base : guide 2024, § 4.3 et
    § 6.3) ; pour un composé plus léger, une crépine dont le sommet est à
    plus de 30 cm sous le niveau d'eau de la date aussi. Seuils propres à
    l'outil, le guide étant qualitatif.
  - *Phase pure* : COHV à 1 % de leur solubilité ou plus (guide 2024,
    § 10.6.5 : « 1 – 10 % de la solubilité »), avec la recommandation
    d'ouvrages en PEHD ou en acier.
  - *Champ* : krigeage étiré dans le sens de l'écoulement d'un rapport
    √10 (dispersivité transversale du dixième de la longitudinale, guide
    2008, annexe 4), et limité aux nœuds où l'aquifère existe ; le même
    champ colore la nappe et sert à l'évolution du panache.
  - *Transport* (guide 2008, annexe 4) : vitesse réelle u = K·J / ωc,
    facteur de retard R = 1 + ρd·Koc·foc / ω, vitesse du polluant u / R.
    Vitesses calculées seulement avec une perméabilité saisie (essai) : les
    gammes par lithologie (Freeze et Cherry, 1979, tableau 2.2) couvrent
    trois à six ordres de grandeur et sont seulement affichées. Avec une
    demi-vie, longueur du panache stationnaire au-delà du front :
    v·ln(C / valeur) / λ (advection et dégradation du premier ordre) ; le
    puits de fermeture aval y est placé quand elle reste à moins de cinq
    portées, sinon elle est seulement signalée. Hypothèses saisissables :
    K, ωc (5 %), ω (30 %), ρd (1,7 kg/l), foc (0,1 %), demi-vie par
    composé.
  - *Crépine conseillée* pour chaque emplacement : à cheval sur la nappe
    (battement de l'ouvrage voisin) pour un composé plus léger que l'eau ;
    jusqu'au mur de l'aquifère sans le traverser pour un composé plus
    dense ; sur la hauteur saturée de l'aquifère sinon.
- **Atténuation tirée des données** : pente de ln C en fonction de la
  distance le long de l'écoulement, de la source (la plus forte
  concentration quantifiée) aux ouvrages quantifiés à moins de 45° de l'axe
  en aval (moindres carrés) : facteur 10 tous les X m, distance où la pente
  prolongée atteint la valeur au-delà du dernier ouvrage qui la dépasse ;
  avec une perméabilité mesurée, constante d'atténuation globale
  k = v·(−pente) et demi-vie apparente (C. J. Newell et al., US EPA,
  EPA/540/S-02/500, 2002), proposée en un clic comme demi-vie du composé.
  Déclin de la source dans le temps (pente de Sen sur ln C, quatre résultats
  quantifiés au moins) : durée de vie de la source, signalée comme telle.
- **Valeurs du guide signalées** : masse volumique du TCE (1,27 dans le
  tableau 13, 1,46 dans les tables de constantes physiques) et du
  tétrachlorure de carbone (1,46 contre 1,59), solubilité de l'éthylbenzène
  (866 mg/l, contre 150 mg/l dans le guide de 2008), solubilités des
  1,2-dichloroéthylènes (sources divergentes selon la température) :
  affichées à côté de la valeur du guide, que le calcul garde. Bromoforme :
  la seconde partie du tableau 13 donne le log Kow avant la masse volumique.
- **Affichage** : bandeau de trois chiffres (côtés non délimités, surface
  où le dépassement est probable, surface au classement douteux avant et
  après les emplacements), trois onglets (Délimitation, Géologie et
  comportement, Emplacements), motif de chaque emplacement en pastille (la
  phrase complète au survol et dans l'export), crépine conseillée en barre
  de profondeur (crépine, aquifère, eau, mur). Dans la frise, une pastille
  sous chaque campagne donne le verdict de la délimitation à cette date,
  calculé avec l'écoulement de la campagne. Dans la vue, le nom des
  emplacements proposés est porté par un trait de rappel, au coin qui ne
  masque aucun nom d'ouvrage (ouvrage choisi, puis ouvrages de suivi, puis
  piézairs) ; échelle graphique en vue de dessus, reprise dans l'image PNG.
- Limites : en inverse distance, ni probabilité ni emplacement « douteux »
  (fermeture seule) ; sous six ouvrages, variogramme par défaut
  (probabilités indicatives) ; la variance de la tendance n'est pas comptée
  (régression-krigeage), l'incertitude est sous-estimée loin des ouvrages.
  Emplacements indicatifs : accès, propriété, réseaux (DT-DICT) et crépine
  à vérifier.

## Sols, gaz du sol, terrain

- Échantillons colorés contre la valeur guide ERM (sols, sur site) ;
  enveloppe au-dessus d'un seuil (inverse distance en trois dimensions,
  limitée aux parcelles), avec son volume.
- **Filières d'évacuation** (`filieres.ts`) : ISDI d'après l'annexe II de
  l'arrêté du 12 décembre 2014 et ses notes (module de Résultats labo) ;
  ISDND / ISDD d'après les seuils de lixiviation de la décision 2003/33/CE
  (annexe, 2.2.2 et 2.4.1) ; au-delà, traitement préalable ; pack incomplet :
  indéterminé. Volumes et tonnages par filière dans le site (chaque bloc
  prend la filière de l'échantillon le plus proche). Orientation indicative :
  le caractère dangereux dépend des propriétés HP 1 à HP 15, l'exploitant du
  site receveur a le dernier mot.
- **Gaz du sol** au niveau de la crépine des piézairs, comparés à titre de
  repère à la valeur R1 de l'air intérieur.
- **PID** en anneaux le long des forages, **observations organoleptiques**
  en repères.

## Schéma conceptuel

`conceptuel.ts`, `cibles.ts` : proposé d'après les données (méthodologie
nationale de gestion des sites et sols pollués, avril 2017) — sources (sols
au-dessus des valeurs guides ou volatils quantifiés, indices
organoleptiques, eaux au-dessus des valeurs de comparaison à la dernière
campagne, gaz du sol), voies de transfert (contact direct, volatilisation,
lixiviation, migration dans la nappe avec son sens), cibles (usagers,
bâtiments du site et riverains de la BD TOPO selon leur usage, prélèvements
déclarés à la BNPE et cours d'eau en aval). Chaque élément se garde ou
s'écarte ; export SVG.

Les cibles bâties suivent l'**usage des bâtiments** (voir ci-dessous) :
usage actuel du site, occupants des bâtiments du site (habitants compris
quand des logements y sont recensés), riverains habitants (bâtiments
résidentiels ou avec logements, nombre de logements, en aval), riverains
travailleurs et public des activités voisines ; bâtiments d'usage non
renseigné à vérifier ; rappel de vérifier les établissements sensibles
quand il y a des commerces et services (circulaire du 8 février 2007).

## Bâtiments et usages

`usages.ts`, `cibles.ts` : les bâtiments de la BD TOPO® (IGN, couche
`batiment`, par API Carto) autour du modèle, avec leurs attributs `usage_1`
et `usage_2` (usage principal et secondaire, issus des Fichiers fonciers de
la DGFiP), `nature`, `hauteur`, `nombre_de_logements`, `nombre_d_etages`.

| Classe | Couleur | Usage BD TOPO |
| --- | --- | --- |
| Résidentiel | ambre `#f2a600` | Résidentiel |
| Commercial et services | framboise `#c2396e` | Commercial et services (bureaux, services, établissements recevant du public) |
| Industriel | violet `#5b44d6` | Industriel |
| Agricole | olive `#7d8f3a` | Agricole |
| Activité sans précision | violet clair `#a99be8` | nature « Industriel, agricole ou commercial » sans usage renseigné |
| Autre usage ou non renseigné | gris `#d6d1c8` | Annexe, Religieux, Sportif, Indifférencié |

Usage « Indifférencié » : l'usage secondaire, sinon des logements recensés
(résidentiel), sinon la nature du bâtiment (serre, silo : agricole) ; la
classe est alors signalée comme déduite. Ambre pour l'habitat et violet pour
l'industrie reprennent les cartes d'occupation du sol (PLU, MOS) ; la palette
est vérifiée pour les daltonismes sur le fond clair de la vue.

**Hauteurs** (`lidar.ts`) : lues dans le modèle numérique de hauteur du
LiDAR HD de l'IGN (MNH = MNS − MNT, couche
`IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93`, 50 cm), chargé
à l'affichage des bâtiments sur l'emprise et 30 m autour : 90e centile des
pixels dont le centre est dans l'emprise du bâtiment (le haut du toit, une
cheminée ou une antenne écartée), six pixels au moins. Sous 1,5 m, le LiDAR
ne voit pas de bâtiment (démoli, emprise décalée) : signalé, la hauteur de
la BD TOPO est gardée. Sinon la BD TOPO, sinon 6 m.

**Posés sur le sol** (`geometries.ts`, `geometrieBatiment`) : chaque
bâtiment a ses murs jusqu'au sol dessiné de la vue, suivi le long de chaque
façade (exagération verticale comprise), et son toit à sa hauteur au-dessus
du point le plus haut du sol sous son emprise (façades, intérieur et nœuds
du maillage du sol) : le sol ne le coupe jamais. Reconstruit quand
l'exagération change. Les emprises au sol (option) sont drapées sur le sol.

**Retirer un bâtiment** (démoli, sans rapport) : « Retirer » dans sa fiche
ou dans le tableau des bâtiments ; il sort de la vue, des tableaux, de la
légende et du schéma conceptuel ; « Tout rétablir » dans l'onglet Calques.
Les bâtiments sont reconnus par leur identifiant BD TOPO (`cleabs`), gardé
dans le dossier.

Dans la vue : calque « Bâtiments et usages » et préréglage du même nom ;
bâtiments à leur hauteur réelle (sans exagération, 6 m quand elle manque),
ceux du site en transparence pour voir les forages, les voisins opaques, ou
en emprise au sol en option ; toit de la couleur de l'usage secondaire quand
il diffère (rez-de-chaussée commercial sous des logements) ; légende avec le
nombre de bâtiments par usage ; fiche au clic (usages, nature, occupants,
logements, étages, hauteur) ; tableau des bâtiments (usage, emplacement sur
le site ou voisin, amont / aval d'après l'écoulement de la dernière
campagne). Usages à confirmer par la visite du site et de ses abords.

## Vue

- Préréglages : Géologie, Nappe et panache, Sols et gaz, Bâtiments et
  usages, Vue d'ensemble.
- Panneau en onglets (Calques, Géologie, Eaux, Sols et gaz, Coupe et vue) ;
  légende repliable.
- Frise proportionnelle au temps : hautes eaux (bleu), basses eaux (ocre),
  niveaux seuls (cercle vide), foration (carré) ; lecture automatique ;
  clavier (flèches, début, fin).
- Outils : sélection (fiches), **forage virtuel** (clic sur le sol :
  colonne de formations avec l'incertitude de leur toit, nappe, concentration
  estimée), **mesure** (distance, horizontale, dénivelé réel).
- Étiquettes désencombrées (piézomètres et sélection d'abord), valeurs au
  survol en option ; lien de chaque fiche vers le log (Logs de forage, ancre
  `#forage=`).
- Bâtiments BD TOPO colorés par usage (voir Bâtiments et usages).
- Image PNG avec les étiquettes ; tableaux des valeurs affichées.
- Calculs lourds (modèle, formations, krigeage, volumes, évolution,
  tendances, délimitation et verdicts par campagne) dans un Web Worker ;
  blocs réduits à leurs faces visibles. La scène (three.js, `rendu.ts`) est
  chargée à l'affichage de la vue, dans un fichier à part.
- Hauteurs en cotes NGF ou en profondeurs (boutons « Hauteurs », voir
  Coordonnées et cotes).
- Composants de la page : `Legende.tsx`, `Tableaux.tsx`, `Filieres.tsx`,
  `Methode.tsx`, `Delimitation.tsx`, `CartesParcelle.tsx`,
  `Rattachements.tsx`, couleurs dans `palettes.ts`.

Le modèle enregistre dans le dossier (`modele-3d.json`) les fichiers
déposés dans l'outil, les sources décochées, les coordonnées et cotes
saisies, les rattachements d'échantillons d'eau, les bâtiments retirés, le
regroupement des formations, les choix du schéma conceptuel, la parcelle et
les composés des cartes, et les réglages de la vue (dont cotes NGF ou
profondeurs).

## Tests

`modele.test.ts`, `calculs.test.ts` (projections et reconnaissance des
systèmes, saisies, points d'investigation du dossier, krigeage, formations et contacts, filières, isopièzes,
évolution du panache, délimitation du panache : quadrants, fermetures calculées à la main, exemple, schéma conceptuel), `dossier.test.ts` (fichiers des
outils relus après un aller-retour par l'encodage du dossier, fiches de
prélèvement, tournées sans analyses, emprise des interpolations),
`usages.test.ts` (classement des usages, usages mixtes et déduits, lecture
des propriétés de la BD TOPO) ; cibles selon l'usage dans `calculs.test.ts`.
`rattachements.test.ts` (composition avec Suivi temporel, chaînes,
propositions, ouvrage rattaché à un forage placé), `verticale.test.ts`
(cotes et profondeurs, graduations), `lidar.test.ts` (URL, lecture du BIL
et sans-donnée, grille du relief, hauteur d'un bâtiment calculée à la
main), `parcelle.test.ts` (surfaces, nœuds non estimés, isoconcentration de
la valeur, choix des composés) et
`components/modele3d/geometries.test.ts` (bâtiment sur un sol en pente :
toit au-dessus du point le plus haut, murs jusqu'au sol, bosse sous
l'emprise ; sol dessiné par triangles).
