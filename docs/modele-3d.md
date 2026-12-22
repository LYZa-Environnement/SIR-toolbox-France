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
IGN (RGE ALTI®) recalé sur les forages, sinon la cote du repère.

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

**Couches géologiques saisies** (onglet Géologie) : une coupe simple du
site, quelques lignes nature / de / à en mètres sous le sol (`modele.ts`,
`couchesValides`, `avecCoupeSaisie`). Elle est donnée à chaque point
placé **sans log**, à partir de son propre sol ; un forage avec son log
garde le sien. La nature est classée comme dans les logs (« Argile
sableuse » : argile). Sans aucun log, chaque couche saisie est une
formation (`configCoupe`, une argile entre deux sables reste une
formation continue) ; avec des logs, couches saisies et logs sont
regroupés par nature. Un regroupement des formations modifié à la main
l'emporte. Les couches servent aussi à la détection de l'aquifère capté
et au panache en volume.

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

## Échantillons placés sur leurs ouvrages

Avant le modèle, chaque échantillon du laboratoire est placé sur son ouvrage
(`lib/modele3d/placement.ts`) : jamais dessiné comme un point à part, sans
coordonnées, dans « Points, coordonnées et cotes ».

- Données du dossier : l'association échantillon → ouvrage du dossier, avec
  les corrections faites dans ses contrôles. Fichiers déposés dans le modèle
  et anciens fichiers des outils : association par le nom, avec les points
  du dossier et les forages des logs (`lib/dossier/association.ts`).
- Deux échantillons d'un même ouvrage dans un rapport : celui qui porte le
  nom de l'ouvrage, sinon le premier, est gardé pour le suivi ; un autre
  prélevé à une autre profondeur sert au panache en volume ; un doublon est
  écarté et signalé.
- Échantillons laissés sans ouvrage (blancs) ou sans ouvrage connu : écartés
  et signalés dans les avertissements de la source.

## Panache en volume

`lib/modele3d/panache3d.ts`. Activé par défaut, à décocher dans l'onglet
Eaux (« Panache en volume, sur toute l'épaisseur de la nappe »). Chaque
résultat d'eau souterraine est alors placé à sa profondeur de prélèvement,
dans cet ordre :

1. la profondeur écrite dans le nom de l'échantillon (« MW1 (5-9 m) »),
   sous le terrain — et les autres niveaux d'un ouvrage prélevé à plusieurs
   profondeurs ;
2. la profondeur de pompage de la fiche de prélèvement de la campagne
   (à 20 jours près), sous le repère ;
3. la crépine de l'ouvrage, sous la nappe de la campagne ;
4. à défaut, le haut de la zone saturée (2 m sous le niveau d'eau).

Puis krigeage ordinaire en trois dimensions du logarithme des concentrations
(la moitié de la LQ pour un non quantifié), avec une distance anisotrope : un
mètre vertical compte pour 10 mètres horizontaux par défaut (réglable : 1, 5,
10, 20, 50), une nappe variant bien plus vers le bas que de côté (Goovaerts
1997, § 2.5 ; Chilès et Delfiner 2012, § 2.5.2) ; variogramme ajusté sur ces
distances ; inverse distance dans la même métrique si le système ne se
résout pas. Un bloc n'est estimé que dans le site, à portée horizontale d'un
ouvrage prélevé, sur **toute l'épaisseur de la zone saturée** (de la nappe
de la campagne à la base du modèle, et au moins jusqu'aux profondeurs
prélevées par les ouvrages voisins : la grille de blocs descend jusqu'au
prélèvement le plus profond, nom de l'échantillon ou fiche de prélèvement,
même sous le fond des logs). Un intervalle prélevé à cheval sur la nappe
(crépine de 5 à 9 m, nappe à 7 m) compte au milieu de sa partie saturée
(8 m). À 3 m au plus des profondeurs prélevées
par les ouvrages voisins, l'estimation est interpolée et classée ; au-dessus
et au-dessous, aucune mesure ne la contraint : un bloc encore au-dessus de
la valeur y est **extrapolé**, dessiné à part en violet pâle et compté à
part (`EXTRAPOLE`, hors du « volume au-dessus de la valeur »). Le panneau
donne les profondeurs prélevées et celle jusqu'où la nappe est estimée.
Deux teintes : au-dessus de la valeur de comparaison, au-dessus de dix fois
(sans valeur de comparaison : le plus faible résultat quantifié). Le volume
d'aquifère concerné est donné, et le tableau des profondeurs retenues dit
d'où vient chacune. Un ordre de grandeur pour orienter les investigations,
pas une cubature.

## Conditions de la nappe

`lib/modele3d/conditions.ts`, section « Conditions de la nappe » sous la vue
et option « Colorer la nappe selon les conditions de la nappe » de l'onglet
Eaux. À la campagne affichée (la dernière campagne d'analyses jusqu'à la date
quand celle-ci n'a que des niveaux d'eau), chaque ouvrage est lu comme dans
[Conditions de la nappe](conditions-nappe.md) : paramètres de terrain de fin
de purge des fiches de prélèvement (oxygène dissous, redox contre Ag/AgCl, pH,
conductivité ; celui du laboratoire à défaut), indicateurs redox du
laboratoire (nitrates, manganèse, fer ferreux sinon dissous sinon total,
sulfates, sulfures, méthane), ramenés aux unités de l'outil.

Deux zonages de la surface de la nappe, au choix :

- **État physico-chimique** : l'oxygène dissous (la moitié de la LQ quand il
  n'est pas quantifié) et le redox sont interpolés chacun entre les ouvrages
  (méthode du modèle, krigeage par défaut), puis chaque nœud est classé avec
  la table d'un ouvrage (`etatPhysicoChimique` : seuils USEPA 1998,
  < 0,5 mg/l anoxique, < −100 mV réducteur) : réducteur, faiblement
  réducteur, transition, modérément oxydant, oxydant. Deux champs interpolés
  séparément peuvent se contredire entre deux ouvrages qui s'accordent (O₂
  élevé, redox bas) : le nœud prend alors l'état de l'ouvrage le plus proche.
  Du brun (réducteur) au bleu (oxydant).
- **Processus redox dominant** (`processusRedox` : McMahon et Chapelle 2008,
  classeur USGS de Jurgens et al. 2009) regroupé en classes ordonnées :
  oxique, mixte, dénitrification, manganèse, suboxique, fer, fer ou
  sulfates, sulfato-réduction, méthanogenèse, anoxique non identifié. Une
  catégorie ne s'interpole pas : chaque nœud prend celle de l'ouvrage le plus
  proche (polygones de Thiessen).

Zones tracées entre les ouvrages et jusqu'à la portée de l'interpolation
au-delà, comme le panache ; surface et ouvrages de chaque zone. La **limite
du panache** du composé choisi (valeur de comparaison) est tracée en rouge
sur les zones, et sa surface est répartie entre elles : part en eau
réductrice et en eau oxydante, lue selon la famille du composé (solvants
chlorés : déchloration réductrice en eau réductrice, USEPA 1998 ;
hydrocarbures : cœur anoxique et biodégradation aérobie sur les franges).
Tableau des conditions de chaque ouvrage (source de chaque valeur au
survol). Zonage indicatif, tiré de quelques ouvrages, pour orienter le
schéma conceptuel.

L'exemple fictif porte, à partir de 2023, nitrates, fer et manganèse
dissous, sulfates et méthane : PZ1 oxique en amont, PZ2 (source de solvants)
et PZ5 (hydrocarbures) réducteurs.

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
- **Pourtour des ouvrages** : le long de l'enveloppe convexe des ouvrages
  analysés, la part où le champ interpolé atteint la valeur ; tracée au sol
  dans la vue (rouge : le panache sort des ouvrages ; vert : en deçà).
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

Dans la vue : calque « Bâtiments et usages » et préréglage du même nom ;
bâtiments à leur hauteur réelle (sans exagération, 6 m quand elle manque),
ceux du site en transparence pour voir les forages, les voisins opaques, ou
en emprise au sol en option ; toit de la couleur de l'usage secondaire quand
il diffère (rez-de-chaussée commercial sous des logements) ; légende avec le
nombre de bâtiments par usage ; fiche au clic (usages, nature, occupants,
logements, étages, hauteur) ; tableau des bâtiments (usage, emplacement sur
le site ou voisin, amont / aval d'après l'écoulement de la dernière
campagne). Usages à confirmer par la visite du site et de ses abords.

## Cartes 2D du panache

Bouton « Modèle 3D | Cartes 2D du panache » au-dessus de la vue
(`lib/modele3d/cartes2d.ts`, `components/modele3d/VuePlan.tsx`) :

- une carte par campagne où le composé est analysé, avec la même
  interpolation, la même emprise de calcul et la même échelle de couleurs que
  la nappe de concentration de la vue 3D, calculées ensemble dans le Web
  Worker ;
- la frise fait défiler les campagnes (Lecture) ; toutes les cartes sont
  aussi côte à côte, un clic en choisit une ; un clic sur un ouvrage ouvre sa
  fiche ;
- isoligne de la valeur de référence, isopièzes et sens d'écoulement de la
  campagne, parcelles, fond du sol choisi dans Calques ;
- moins de 3 ouvrages à une campagne : carte signalée comme indicative ;
- export PNG de la carte affichée ou de toutes les campagnes sur une planche.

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
- Composants de la page : `Legende.tsx`, `Tableaux.tsx`, `Filieres.tsx`,
  `Methode.tsx`, `Delimitation.tsx`, couleurs dans `palettes.ts`.

Le modèle enregistre dans le dossier (`modele-3d.json`) les fichiers
déposés dans l'outil, les sources décochées, les coordonnées et cotes
saisies, le regroupement des formations, les choix du schéma conceptuel et
les réglages de la vue.

## Tests

`modele.test.ts`, `calculs.test.ts` (projections et reconnaissance des
systèmes, saisies, points d'investigation du dossier, krigeage, formations et contacts, filières, isopièzes,
évolution du panache, délimitation du panache : quadrants, fermetures calculées à la main, exemple, schéma conceptuel), `dossier.test.ts` (fichiers des
outils relus après un aller-retour par l'encodage du dossier, fiches de
prélèvement, tournées sans analyses, emprise des interpolations),
`usages.test.ts` (classement des usages, usages mixtes et déduits, lecture
des propriétés de la BD TOPO) ; cibles selon l'usage dans `calculs.test.ts`.

## Diagnostic

Chaque ouverture du modèle 3D tient un journal (`frontend/src/lib/diagnostic.ts`) : étapes (lecture et décodage de chaque fichier du dossier, assemblage, calculs du worker, construction de la scène) avec leur durée, tailles des données, blocages de la page de plus de 200 ms avec l’étape en cours, et un signe de vie chaque seconde. Il est écrit dans le navigateur au fur et à mesure : après un blocage, la page **Diagnostic** (`#/diagnostic`, lien sous l’introduction du modèle 3D et sur l’écran d’erreur) montre l’étape commencée et jamais terminée, et permet de copier le rapport.

Les dépendances des calculs du worker doivent être stables (mémorisées) : un objet recréé à chaque affichage relance le calcul, dont le résultat provoque un nouvel affichage, sans fin.

### Bilan des échantillons du panache en volume

Sous le panache en volume, le **bilan des échantillons** liste chaque résultat du composé à la campagne : utilisé (profondeur retenue et d’où elle vient) ou non, et pourquoi — exclu dans le suivi, ouvrage absent du modèle (ni point du dossier ni log de ce nom : l’associer dans les contrôles du dossier), ouvrage sans coordonnées, profondeur inconnue, doublon ou échantillon écarté à la mise en place sur les ouvrages (`placements`, tenu par `placement.ts`). Il se copie pour être transmis. Sans résultat à la campagne, il donne les campagnes où le composé est analysé.

### Diagnostic des prélèvements dans les blocs

Un échantillon « utilisé » au bilan peut tout de même ne pas apparaître dans les blocs du panache. Le **diagnostic** (sous le bilan, ouvert dès qu’un prélèvement est en cause) reprend chaque prélèvement et teste les blocs de sa colonne sur l’intervalle prélevé, comme le calcul du panache : grille de blocs (elle descend jusqu’au fond du forage ou du prélèvement le plus profond), emprise du modèle (parcelles du site, ou zone couverte par les logs), nappe interpolée de la campagne, base du modèle (qui suit les forages les plus profonds), dixième de la valeur. Il donne ensuite la concentration estimée au centre des blocs et compare leur classe à la classe mesurée. Le verdict : représenté, non quantifié, sous le dixième de la valeur (c’est normal), hors de la grille, hors de l’emprise, au-dessus de la nappe, sous la base, ou atténué par l’interpolation (krigeage lissant une valeur isolée, résultats moyennés au même point). Il se copie (`diagnostiquerPoint`, `panache3d.ts`).

Quand la date affichée n’a que des niveaux d’eau (tournée de fiches sans analyses), le panache en volume est celui de la dernière campagne d’analyses jusqu’à cette date, et le panneau le dit.

### Profondeur de prélèvement des eaux

Pour chaque échantillon, dans l’ordre : la profondeur écrite dans son nom (seule façon de distinguer plusieurs niveaux d’un même ouvrage) ; la profondeur de prélèvement de la fiche de prélèvement de l’ouvrage la plus proche de la campagne (20 jours au plus), sous son repère ; la crépine notée sur cette fiche ; la crépine du log ; le haut de la nappe. Les fiches sont lues quel que soit le libellé de la case (« Prof. de pompage », « Profondeur de prélèvement », « Prof. pompe », « Profondeur d’aspiration », « Position de la pompe », « Pompe placée à », « Niveau de prélèvement »), avec ou sans unité, en une profondeur ou un intervalle. Le bilan dit ce que la fiche a donné pour chaque ouvrage et signale ce qui est à vérifier : prélèvement hors de la crépine, nom et fiche en désaccord de plus d’un mètre.

La pompe est souvent notée depuis le fond de l’ouvrage (« fond - 1 m », « fond -0,5 », « 1 m au-dessus du fond », « fond - 50 cm ») : la profondeur de prélèvement est alors la profondeur de l’ouvrage notée sur la même fiche moins cet écart, calculée dès la lecture de la fiche et donc la même dans tous les outils (modèle 3D, conditions de la nappe, fiche d’ouvrage du dossier, choix des échantillons à sortir de Résultats labo). Sans profondeur d’ouvrage sur la fiche, le modèle 3D prend celle du log.

### Classes du panache en volume

Cinq classes, du plus clair au plus foncé : étendue élargie (au moins le dixième de la valeur de comparaison, là où la contamination s’estompe), au-dessus de la valeur, de dix fois, de cent fois, puis la source potentielle — le cœur du panache, au moins un tiers de la plus forte concentration estimée, autour du maximum mesuré (ouvrage et profondeur dans la légende). Le volume de chaque classe est donné dans la légende ; « volume au-dessus de la valeur » compte les classes 2 à 5 ; l'extrapolé (violet pâle, au-delà des profondeurs prélevées) a son propre volume. Les prélèvements sont dessinés à leur profondeur sur leur ouvrage (une boule par niveau pour un ouvrage prélevé à plusieurs profondeurs), dans la couleur de leur classe ; masquer la géologie pour les voir dans le volume.

### Échelle de couleurs réglée à la main

Dans l’onglet Eaux, « Régler l’échelle de couleurs à la main » remplace, pour le composé choisi, les classes automatiques par des paliers saisis : jusqu’à cinq, chacun une borne basse (dans l’unité du composé) et une couleur. Ils partent des classes du panache en volume (dixième de la valeur de comparaison, valeur, dix, cent fois, puis la source potentielle ou mille fois la valeur), ou, sans valeur de comparaison, de cinq paliers répartis sur le logarithme des concentrations mesurées ; « Repartir de la valeur de comparaison » les remet. Les mêmes paliers colorent la nappe, les ouvrages et le panache en volume ; sous le premier, gris clair. Le volume « au-dessus de la valeur » reste compté sur la valeur de comparaison, et l’extrapolé garde sa couleur. L’échelle s’enregistre par composé dans le dossier (`echellesEaux`) ; changer une couleur ne relance pas le calcul du panache, changer une borne le relance (`bornes` de `calculerPanache3D`).
