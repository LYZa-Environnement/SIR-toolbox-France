# Pollution concentrée et terres à excaver

Page : `frontend/src/pages/ZoneSource.tsx` — catégorie **4. Synthèse et
modèle conceptuel**. Calculs : `frontend/src/lib/zone-source/`, graphiques
et carte : `frontend/src/components/zone-source/`.

Délimiter la pollution concentrée des sols au sens de la méthodologie
nationale de gestion des sites et sols pollués (ministère de la Transition
écologique, avril 2017), puis chiffrer les terres concernées pour le plan de
gestion : volumes par tranche de profondeur et par filière d'évacuation,
installations de traitement les plus proches, ordre de grandeur des coûts.

## Ce que dit la méthodologie

- **Pollution concentrée** (§ 3.1.1) : « un volume fini de milieu souterrain
  au sein duquel les concentrations en une ou plusieurs substances sont
  significativement supérieures aux concentrations de ces mêmes substances à
  proximité immédiate de ce volume ». Sa suppression est recherchée en
  priorité, et à défaut justifiée par un bilan coûts-avantages (§ 3.1.2).
- **Seuil de coupure théorique** (§ 3.2.1) : au-dessus, il est intéressant
  de traiter les sols pour retirer un maximum de masse en ne traitant qu'un
  volume limité. Il se détermine par les constats de terrain (a), la
  distribution des concentrations (b), une méthode cartographique (c) et un
  bilan massique (d), indépendamment de la mobilité, des techniques, des
  usages, des objectifs de qualité, des risques et des coûts ; les objectifs
  de réhabilitation en tiennent compte ensuite (§ 3.3).
- Le GT Pollution concentrée de l'UPDS (boîte à outils citée par la
  méthodologie) recommande une délimitation reposant sur la convergence d'au
  moins deux méthodes ; la journée technique BRGM / UPDS / ADEME du
  30 septembre 2015 (« Identification, localisation et gestion des sources de
  pollution et des pollutions concentrées ») illustre les bilans massiques
  par plan de maillage et par courbes d'isoconcentration.

## Données d'entrée

Les sols du **dossier d'étude**, relus sans les modifier comme le fait le
Modèle 3D (`lib/modele3d/dossier.ts`, `assemblage.ts`) : Logs de forage
(échantillons et résultats rattachés), Résultats labo (sols), points
d'investigation (coordonnées en Lambert 93), parcelles du site. Ou des
**fichiers déposés** : classeur de saisie des logs, rapports du laboratoire
sur sols. Un rapport seul suffit : ses échantillons nommés d'après le
sondage et les profondeurs (« S3 (0,5-1 m) ») font les sondages
(`donnees.ts`), placés par les points d'investigation ou par les
coordonnées saisies dans l'outil. Un **exemple fictif** (`exemple.ts`) :
vingt sondages sur une maille de 8 m autour d'une ancienne cuve, pack ISDI
complet sur chaque échantillon.

## Démarche

1. **Indicateur** : le paramètre suivi (proposé : hydrocarbures C10-C40 s'ils
   sont mesurés, sinon le paramètre le plus au-dessus de sa valeur guide
   ERM), en mg/kg MS ; les résultats sous la LQ pris à zéro, à la moitié de
   la LQ ou à la LQ.
2. **Distribution** (§ 3.2.1.b, `distribution.ts`) : fréquences cumulées,
   centiles, ruptures de pente recherchées sur le diagramme de probabilité
   log-normal (Sinclair, A.J., 1974, *Selection of threshold values in
   geochemical data using probability graphs*, J. Geochem. Explor. 3,
   129–149) : ajustements à deux et trois segments, retenus au critère
   d'information bayésien.
3. **Cartographie par tranche de profondeur** (§ 3.2.1.c, `geometrie.ts`,
   `bilan.ts`) : tranches sous le terrain naturel (par défaut d'un mètre,
   jusqu'à l'échantillon le plus profond). Dans une tranche, la concentration
   d'un sondage est la moyenne de ses échantillons pondérée par l'épaisseur
   commune avec la tranche (ou leur maximum). Trois méthodes :
   - **polygones de Thiessen** (par défaut) : chaque sondage représente le
     terrain plus proche de lui que de tout autre — la méthode du « plus
     proche voisin » que cite la méthodologie, équivalente au bilan par plan
     de maillage. Cellules exactes (découpage de l'emprise par les
     médiatrices), limitées à la **portée** du sondage (par défaut
     l'espacement médian des sondages) : au-delà, le terrain n'est pas
     caractérisé ;
   - **inverse des distances** et **krigeage ordinaire** (tendance plane,
     `lib/modele3d/krigeage.ts`) sur une grille d'environ 6 000 mailles par
     tranche, pour vérifier la convergence des méthodes.

   L'emprise : les parcelles du site, sinon l'enveloppe convexe des sondages
   élargie d'une marge (par défaut la moitié de l'espacement médian).
4. **Bilan massique** (§ 3.2.1.d) : masse = volume × masse volumique sèche ×
   concentration (1,6 t/m³ par défaut). Tableau par gamme de concentrations
   (tableau 7 de la méthodologie, cumuls depuis la gamme la plus
   concentrée), parts du volume et de la masse par gamme (figure 6), courbe
   de Pareto (masse cumulée selon le volume cumulé, terres classées de la
   plus concentrée à la moins concentrée).
5. **Seuils proposés** : le long de la courbe, la pente vaut C / C̄ (C̄
   concentration moyenne des terres). D'où le **coude** (C = C̄ : au-delà,
   chaque m³ porte plus que sa part de la masse ; point le plus éloigné de la
   diagonale), le seuil où ce rapport atteint 2 (« ratio supérieur à 2 » de
   l'exemple de la méthodologie, réglable), le seuil retenant **80 % de la
   masse** (repère du principe de Pareto) et les ruptures de pente. Valeurs
   arrondies (1 ; 1,5 ; 2 ; 2,5 ; 3 ; 4 ; 5…). On en choisit un, ou on saisit
   le sien.
6. **Pollution concentrée** : volume, tonnage, masse et leurs parts au-dessus
   du seuil, tranche par tranche ; hachurée sur la carte.

## Filières d'évacuation

`filieres.ts`, échantillon par échantillon, puis par cellule (la filière la
plus contraignante des échantillons du sondage dans la tranche) :

| Filière | Critère |
| --- | --- |
| ISDI | arrêté du 12 décembre 2014, annexe II et ses notes (module de Résultats labo, `lib/resultats/expert/isdi.ts`) |
| ISDI+ | même arrêté, article 6 : seuils adaptés par l'arrêté préfectoral de l'ISDI — lixiviation jusqu'à 3 fois l'annexe II, sauf le COT sur éluat ; en contenu total, le seul COT jusqu'à 2 fois. Facteurs réglables (3 et 2 au plus) |
| Biocentre | dépassements des seuls paramètres organiques biodégradables (HCT, HAP, BTEX, COT, COT sur éluat, phénols), sous des limites réglables (par défaut HCT 10 000, HAP 500, BTEX 100 mg/kg) — sans valeur réglementaire, à régler sur les biocentres consultés |
| ISDND | non inerte, lixiviation sous les seuils ISDND (décision 2003/33/CE, annexe, 2.2.2) |
| ISDD | lixiviation au-dessus des seuils ISDND, sous les seuils ISDD (2.4.1) |
| Stabilisation | lixiviation d'un paramètre minéral au-dessus des seuils ISDD : traitement préalable puis ISDD |
| Traitement thermique | PCB ≥ 50 mg/kg (polluant organique persistant à détruire, règlement (UE) 2019/1021, annexe IV) ; organiques au-delà des limites du biocentre |
| Indéterminé | pack incomplet sans dépassement |

Un pack incomplet avec dépassement donne une filière minimale. Orientation
indicative : le caractère dangereux dépend des propriétés HP 1 à HP 15, pas
de la seule lixiviation, et l'exploitant de l'installation receveuse a le
dernier mot. Volumes par tranche et par filière : pour la pollution
concentrée, ou pour toutes les terres des tranches (projet de
terrassement).

## Installations de traitement

`installations.ts` : l'API Géorisques des installations classées
(`api/v1/installations_classees`, celle de `lib/georisques.ts`) autour du
site (adresse du dossier, sinon centre des sondages, ou adresse saisie), par
cercles de 20 km (le plafond qu'applique la page Données
environnementales), en grille hexagonale pour couvrir 20 à 120 km.
Rubriques de la nomenclature (annexe à l'article R. 511-9 du code de
l'environnement) : 2760-1 ISDD, 2760-2 ISDND, 2760-3 ISDI (ISDI+ à
confirmer), 2770 et 3520 traitement thermique de déchets dangereux, 2771
(non dangereux), 2790, 2791, 3510 et 3532 traitement de déchets (biocentres
parmi d'autres : à confirmer ; un nom de biocentre est reconnu), 3540
précisée par l'alinéa de la 2760. Sites non classés ou en cessation écartés.
Les trois plus proches par filière, à vol d'oiseau ; **distances par la
route** à la demande (service d'itinéraire de l'IGN Géoplateforme,
`bdtopo-osrm`, voiture, le plus rapide). Une installation peut être ajoutée
à la main (devis, contrat cadre) par son adresse.

Les noms de champs de l'API (rubriques : `numeroRubrique`, `alinea`) sont
lus avec tolérance (`rubriquesDe`) ; s'ils manquaient dans les réponses, les
installations ne seraient reconnues qu'à leur nom, et l'outil le signale.

## Coûts

`couts.ts` : par filière, tonnage (volume en place × masse volumique en
place, 1,8 t/m³ par défaut), rotations (charge utile réglable), acceptation
(€/t), transport (€/t/km × distance aller : par la route quand elle est
calculée, sinon à vol d'oiseau × 1,3), terrassement (€/m³). **Aucun prix par
défaut** : ceux des devis ou contrats. Le graphique coût – part de la masse
retirée, un point par seuil, alimente le bilan coûts-avantages (le rapport
« % masse / % coût » de la journée technique de 2015). Un ordre de
grandeur, pas un chiffrage de travaux.

## Export

Classeur Excel (`export.ts`) : synthèse (hypothèses, pollution concentrée
par tranche, seuils proposés, convergence des méthodes), bilan massique
(tableau 7), distribution, terres par tranche et filière, installations,
coûts et coûts par seuil, échantillons avec leur filière et ses motifs,
méthode.

L'outil enregistre dans le dossier (`zone-source.json`) les fichiers
déposés, les réglages, le seuil retenu, les critères des filières, les
installations trouvées ou saisies, les choix de destination et les prix.

## Tests

`calculs.test.ts` (géométrie, Thiessen, bilan massique calculé à la main,
seuils, distribution et ruptures, filières), `installations.test.ts`
(lecture des réponses Géorisques, couverture des cercles de recherche,
coûts), `exemple.test.ts` (l'exemple de bout en bout).
