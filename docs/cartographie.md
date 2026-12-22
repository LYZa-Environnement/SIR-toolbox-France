# Cartographie des résultats

Page : `frontend/src/pages/Cartographie.tsx` — catégorie **4. Synthèse et
modèle conceptuel**, et « Analyser et exporter » du dossier. Calculs et
tracé : `frontend/src/lib/cartographie/` ; carte à l'écran :
`frontend/src/components/cartographie/`.

Une carte 2D à l'échelle, avec un graphique sur chaque point.

## Données

Les mêmes que le modèle 3D (`lireSourcesDossier`, `preparerDonnees`) : eaux
souterraines, sols et gaz du sol du dossier, ou fichiers déposés. Ouverte
depuis « Analyser et exporter », la carte se limite aux fichiers cochés (les
logs restent lus pour leurs coordonnées).

- Coordonnées : points d'investigation du dossier, sinon suivi, sinon logs,
  converties en Lambert 93. Les points sans coordonnées sont listés.
- Sols et gaz du sol : une campagne par mois de prélèvement ; pour les sols,
  la valeur la plus forte sur la profondeur.
- Valeurs de comparaison : celles de Suivi temporel (eaux) et des réglages
  du dossier (sols, gaz).

## Sur chaque point

- **Évolution d'un paramètre** : courbe sur les campagnes choisies, valeur de
  comparaison en tireté (« VC 10 »), dépassements en rouge, non quantifiés en
  creux à la LQ. Une valeur de comparaison plus de cinq fois supérieure aux
  mesures sort de l'axe et s'écrit « VC 100 ↑ » (l'échelle logarithmique la
  montre). Axe vertical : un seul pour tous les points, ou deux quand les
  teneurs s'écartent trop (rapport de 4) — « Teneurs les plus fortes » (bandeau
  bleu) et « Teneurs plus faibles » —, la coupure étant celle qui laisse les
  courbes les plus lisibles ; réglable (commun, deux, propre à chaque point).
  Le niveau de la nappe et les paramètres de terrain se tracent
  aussi.
- **Plusieurs composés** par graphique (sept au plus, ou une famille en un
  clic), ramenés à l'unité du premier choisi : une couleur chacun, dans l'ordre
  de dégradation, valeur de comparaison en tireté de la même couleur,
  dépassements cerclés de rouge. Seuls les paramètres de même nature d'unité
  se proposent.
- **Boxplot par année** des mêmes paramètres, au choix : boîte du premier au
  troisième quartile, médiane, moustaches du minimum au maximum, chaque mesure
  en point (non quantifiés à la LQ). La légende signale les années de moins de
  5 mesures ; une mesure seule reste un point. À plusieurs composés, les
  boîtes sont côte à côte, sans les points.
- **Camembert** : sept paramètres au plus, ramenés à l'unité du premier ; ceux
  qui ne s'additionnent pas sont écartés et signalés, ainsi qu'une somme
  choisie avec ses propres composés. Valeur : dernière campagne du point,
  moyenne ou maximum. Un résultat non quantifié compte zéro. Les
  solvants chlorés suivent l'ordre de dégradation (`cohv.ts` : PCE, TCE, DCE,
  CV, éthène). Sous le disque, le total ; un anneau rouge
  marque au moins un dépassement.

## Fond, couches, mise en page

- Fonds : Plan IGN, photographie aérienne actuelle ou 1950-1965, état-major,
  carte géologique 1/50 000, sans fond.
- Couches : limite de la parcelle (site du dossier), isopièzes de la dernière
  campagne choisie ayant trois niveaux NGF (krigeage du modèle 3D), cadastre,
  cours d'eau, géologie en transparence, BSS (un clic ouvre la fiche).
- Croix du nord (nord de la grille Lambert 93), barre d'échelle et échelle
  numérique valable pour une impression en A4, sources.
- Légende facultative (case « Afficher la légende », au-dessus de la carte) :
  elle rappelle la valeur de comparaison de chaque composé et sa source, en
  courbes, boxplots et camemberts.
- Les courbes se placent seules autour du site, sans se recouvrir
  ni croiser leurs traits de rappel : la
  parcelle (à défaut, le contour des points) reste dégagée. Le cadrage laisse
  d'autant plus de place qu'il y a de courbes, et leur taille est la plus
  grande qui tienne ; un curseur la règle à la main. Les camemberts restent
  sur leur point. Tout graphique se déplace en le glissant,
  sans que les autres bougent.

## Exports

PNG, SVG, impression ou PDF en A4. Un serveur public qui n'autorise pas la
copie de ses images est absent du PNG et du SVG (un message le dit) ;
l'impression garde ce qui s'affiche.
