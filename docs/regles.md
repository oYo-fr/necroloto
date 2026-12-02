# Règles du Nécroloto

Ces règles reprennent celles du fichier Excel « Nécroloto 2026 », qui a servi de modèle.

## Calendrier d'une partie

Une partie est rattachée à une conversation de groupe Telegram et dure une année civile.

| Période | Ce qui est permis |
|---|---|
| 1er → 15 janvier (lancement) | Tout joueur peut ajouter et modifier des People, et poser, modifier ou retirer ses paris. |
| 15 janvier (date de référence) | Dernier jour de la phase de lancement. Les âges sont calculés à cette date. Les paris et les cotes sont figés à minuit (heure de Paris). |
| 15 janvier → 31 décembre | Les décès sont enregistrés et les gains s'accumulent. |

Les paris sont visibles par tous les joueurs, y compris pendant la phase de lancement.

### Décès pendant la phase de lancement

Si une People meurt pendant la phase de lancement :
- les joueurs qui avaient déjà parié sur elle gagnent leurs points normalement ;
- ces paris sont verrouillés : on ne peut plus les modifier ni les retirer ;
- on ne peut plus poser de nouveau pari sur elle ;
- la People elle-même n'est plus modifiable.

Sa cote reste calculée normalement et n'est figée que le 15 janvier, comme les autres.

## Paramètres

- **Date de référence** : 15 janvier de l'année de la partie.
- **Budget** : 20 points par joueur, à répartir entre les paris.

## People

Une People a un nom, une date de naissance, un lien Wikipédia et éventuellement une date de décès.

- **Âge** : âge en années révolues à la date de référence.
- **NecroScore** = (âge de la People la plus âgée de la liste) − (âge de la People) + 1.
  La plus âgée vaut 1 ; plus une People est jeune, plus son NecroScore est élevé.
- **Cote** = nombre de joueurs de la partie ÷ nombre de paris portant sur cette People.
  Un joueur est un membre du groupe qui a au moins un pari.
  Moins une People est choisie, plus sa cote est haute. Une People sans pari a une cote de 0.

## Paris

Un pari associe un joueur, une People et une mise. Un joueur ne peut pas parier deux fois sur
la même People : pour miser davantage, il augmente la mise de son pari existant.

- **Valeur** = mise × NecroScore × cote.
- **Gain** = la valeur si la People est décédée pendant l'année de la partie, sinon 0.
  Une People déjà décédée avant le 1er janvier ne peut pas être ajoutée.
- La somme des mises d'un joueur ne peut pas dépasser le budget.

## Décès

Le bot vérifie chaque jour sur Wikidata si des People sont mortes et l'annonce dans le groupe.
Un décès peut aussi être saisi à la main dans la Mini App. Seuls comptent les décès survenus
pendant l'année de la partie, et la date ne peut pas être dans le futur.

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
