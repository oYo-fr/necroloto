# Règles du Nécroloto

Ces règles reprennent celles du fichier Excel « Nécroloto 2026 », qui a servi de modèle.

## Calendrier d'une partie

Une partie est rattachée à une conversation de groupe Telegram et dure une année civile.

| Période | Ce qui est permis |
|---|---|
| Avant le 1er janvier (préparation) | Comme pendant le lancement : la partie de l'année suivante est ouverte. |
| 1er → 15 janvier (lancement) | Tout joueur peut ajouter et modifier des People, et poser, modifier ou retirer ses paris. |
| 15 janvier (date de référence) | Dernier jour de la phase de lancement. Les âges sont calculés à cette date. Les paris et les cotes sont figés à minuit (heure de Paris). |
| 15 janvier → 31 décembre | Les décès sont enregistrés et les gains s'accumulent. |

Les paris sont visibles par tous les joueurs, y compris pendant la phase de lancement.

### Décès avant le début de la partie

Une People qui meurt avant le 1er janvier est retirée de la partie, et les mises posées sur
elle sont rendues aux joueurs.

### Décès pendant la phase de lancement

Si une People meurt pendant la phase de lancement :
- les joueurs qui avaient déjà parié sur elle gagnent leurs 👼 normalement ;
- ces paris sont verrouillés : on ne peut plus les modifier ni les retirer ;
- on ne peut plus poser de nouveau pari sur elle ;
- la People elle-même n'est plus modifiable.

Sa cote reste calculée normalement et n'est figée que le 15 janvier, comme les autres.

## Paramètres

- **Date de référence** : 15 janvier de l'année de la partie.
- **Budget** : 20 💀 par joueur, à répartir entre les paris. Les mises se comptent en 💀, les gains en 👼.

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

Le bot vérifie toutes les 15 minutes sur Wikidata si des People sont mortes et l'annonce dans le groupe. Dans un groupe à sujets, `/ici` tapé dans un sujet y envoie les annonces (sinon elles vont dans « General »).

Le bouton 🕯️ de la Mini App annonce un décès à partir d'une page Wikipédia. Pour une People de la liste, c'est comme « Signaler le décès » sur sa fiche. Pour quelqu'un d'autre (décès des 60 derniers jours), le bot prévient le groupe que personne ne l'avait. Tout décès, trouvé par le bot ou signalé à la main, est annoncé dans le groupe et montré une fois à chaque membre dans la Mini App. Les annonces de décès citent le premier paragraphe de Wikipédia.

Du 1er au 15 janvier, à minuit (heure de Paris), le bot rappelle chaque jour combien de jours il reste pour parier ; le message du 1er janvier souhaite en plus la bienvenue.
Un décès peut aussi être saisi à la main dans la Mini App. Seuls comptent les décès survenus
pendant l'année de la partie (ou avant son début, qui retirent la People), et la date ne peut
pas être dans le futur.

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
