# Règles du Nécroloto

Ces règles reprennent celles du fichier Excel « Nécroloto 2026 », qui a servi de modèle.

## Calendrier d'une partie

Une partie est rattachée à une conversation de groupe Telegram et dure une année civile.

| Période | Ce qui est permis |
|---|---|
| 1er → 31 décembre (préparation) | Comme pendant le lancement : la partie de l'année suivante s'ouvre le 1er décembre, et le bot l'annonce dans le groupe. |
| 1er → 15 janvier (lancement) | Tout joueur peut ajouter et modifier des People, et poser, modifier ou retirer ses paris. |
| 15 janvier (date de référence) | Dernier jour de la phase de lancement. Les âges sont calculés à cette date. Les paris et les cotes sont figés à minuit (heure de Paris). |
| 15 janvier → 31 décembre | Les décès sont enregistrés et les gains s'accumulent. |

Les paris sont visibles par tous les joueurs, y compris pendant la phase de lancement.

### Décès avant le début de la partie

Un People qui meurt avant le 1er janvier est retiré de la partie, et les mises posées sur
lui sont rendues aux joueurs.

### Décès pendant la phase de lancement

Si un People meurt pendant la phase de lancement :
- les joueurs qui avaient déjà parié sur lui gagnent leurs 👼 normalement ;
- ces paris sont verrouillés : on ne peut plus les modifier ni les retirer ;
- on ne peut plus poser de nouveau pari sur lui ;
- le People lui-même n'est plus modifiable.

Sa cote reste calculée normalement et n'est figée que le 15 janvier, comme les autres.

## Paramètres

- **Date de référence** : 15 janvier de l'année de la partie.
- **Budget** : 20 💀 par joueur, à répartir entre les paris. Les mises se comptent en 💀, les gains en 👼.

## People

Un People a un nom, une date de naissance, un lien Wikipédia et éventuellement une date de décès.
Pour l'ajouter, on le cherche par son nom (ou on colle son lien Wikipédia) et on choisit
l'article parmi ceux trouvés : le nom et la date de naissance sont repris de Wikidata.

- **Âge** : âge en années révolues à la date de référence.
- **NecroScore** = (âge du People le plus âgé de la liste) − (âge du People) + 1.
  Le plus âgé vaut 1 ; plus un People est jeune, plus son NecroScore est élevé.
- **Cote** = nombre de joueurs de la partie ÷ nombre de paris portant sur ce People.
  Un joueur est un membre du groupe qui a au moins un pari.
  Moins un People est choisi, plus sa cote est haute. Un People sans pari a une cote de 0.

## Paris

Un pari associe un joueur, un People et une mise. Un joueur ne peut pas parier deux fois sur
le même People : pour miser davantage, il augmente la mise de son pari existant.

- **Valeur** = mise × NecroScore × cote.
- **Gain** = la valeur si le People est décédé pendant l'année de la partie, sinon 0.
  Un People déjà décédé ne peut pas être ajouté (le lien Wikipédia permet de le vérifier).
- La somme des mises d'un joueur ne peut pas dépasser le budget.

## Décès

Un décès n'est enregistré que s'il est confirmé par Wikidata (date de décès, propriété P570).
Il y a deux façons de le constater :
- le bot vérifie toutes les 15 minutes les People encore vivants de toutes les parties du groupe
  (années passées, en cours et suivante) ;
- n'importe quel membre peut l'annoncer avec le bouton 🕯️ de la Mini App, à partir d'un nom
  (recherche sur Wikipédia, puis choix parmi les articles trouvés) ou d'un lien Wikipédia, que la
  personne soit dans une liste ou non (hors des listes, seulement pour un décès des 60 derniers
  jours). La fenêtre montre la personne avant l'annonce, et permet de remplacer sa photo par une
  image de son choix (lien https).

Dans les deux cas, le décès est traité une seule fois pour le groupe, dans toutes ses parties :
- dans la partie de l'année du décès, les paris sur lui rapportent leurs 👼 ;
- dans une partie suivante, il est retiré et les mises sont rendues (« avant l'heure, c'est pas
  l'heure ») ;
- dans une partie précédente, il a survécu : rien n'est gagné (« après l'heure, c'est plus
  l'heure »).

Si le bot constate lui-même la mort d'un People sur lequel personne n'a parié, dans aucune partie,
il l'enregistre sans l'annoncer ; le bouton 🕯️ permet toujours de l'annoncer.

Sinon, le bot l'annonce dans le groupe (dans le sujet choisi avec `/ici` pour un groupe à sujets,
sinon dans « General ») : premier paragraphe de Wikipédia, gagnants, joueurs qui l'avaient
une année trop tôt ou trop tard, ou « Personne ne l'avait celui-ci. », avec un bouton qui ouvre
la fenêtre du défunt dans la Mini App (et de là, Wikipédia). Chaque membre le voit
ensuite une fois en ouvrant la Mini App : d'abord une fenêtre personnelle s'il a gagné (ou s'il
l'avait l'année d'avant ou d'après), puis le résumé commun.

## Messages du bot

- 1er décembre, minuit (heure de Paris) : « Les paris sont ouverts ! 💀 À votre avis, qui
  partira en … ? »
- 31 décembre, 23:59:59 : « Bonne année ! Profitez-en, car certains n'ont pas cette chance... »,
  aux groupes qui ont joué l'année qui se termine, avec un bouton vers le bilan de l'année.
- Du 1er au 15 janvier, minuit : compte à rebours des jours qui restent pour parier ; le message
  du 1er janvier souhaite en plus la bienvenue.

## Bilan de l'année

À partir du 31 décembre à 23:59 et jusqu'au 31 janvier, chaque joueur de la partie qui se
termine voit une fois son bilan en ouvrant la Mini App : les People qui lui ont rapporté des 👼
(ou une fenêtre moqueuse s'il n'a rien trouvé), un par un dans l'ordre des décès ; ceux qu'il a
ratés mais que d'autres avaient ; les siens morts une année suivante (« après l'heure, c'est plus
l'heure ») ; puis son score final et le classement ; enfin le podium. Le bilan des années
terminées peut être revu depuis la fenêtre « Paramètres » (menu ⋮ de la Mini App).

## Parties importées

Une partie peut être importée d'un tableur (comme l'Excel 2026). Ses joueurs n'ont pas encore
de compte Telegram associé : chaque membre du groupe se reconnaît une fois dans la Mini App
(« C'est moi ») et récupère ainsi les paris de ce joueur.

## Statistiques par joueur

| Statistique | Calcul |
|---|---|
| Gains | Somme des gains de ses paris. |
| Mise | Somme de ses mises. |
| Disponible | Budget − mise. |
| Nombre de paris | Nombre de paris posés. |
| Mise moyenne | Mise ÷ nombre de paris. |
| NecroScores | Somme des NecroScores des People choisies. |
| NecroScore moyen | NecroScores ÷ nombre de paris. |

Le classement trie les joueurs par gains décroissants.
