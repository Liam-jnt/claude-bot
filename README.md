# Claude Bot — cryptos + bourse

Un bot qui gère un budget que tu lui confies, sur les 80 cryptos les plus échangées de Coinbase et 166 actions et fonds américains
(Apple, Nvidia, Tesla, S&P 500, or, pétrole…). Liste des actions modifiable dans `lib/assets.js`, nombre de cryptos dans `lib/bot.js` (`cryptoCount`). Tu vois dans l'appli tout ce qu'il fait avec ton argent, et pourquoi.

## Ses règles

1. **Il note chaque placement.** Toutes les 6 h, il rejoue ses 7 stratégies sur l'historique de chaque
   crypto et chaque action, avec ta règle de vente. Il garde la meilleure, avec son **gain moyen par achat ± marge d'erreur**
   (95 %). Il classe tout sur le cas prudent (gain moins marge). Il ne touche pas à un placement sans stratégie gagnante :
   il faut au moins 10 achats testés et un gain encore positif une fois la marge retirée. Il peut donc rester longtemps sans acheter.
2. **Il achète** le mieux noté au moment où sa stratégie donne un signal. Le budget est partagé entre
   3 placements maximum (réglable).
3. **Il laisse monter.** Pas d'objectif de vente : tant que ça monte, il garde.
4. **Il vend si ça retombe de 20 %** depuis le plus haut atteint après l'achat (réglable de 10 à 30 %).
   L'argent revient dans le budget et il le replace sur le prochain meilleur placement. Il ne rachète pas le même
   pendant 24 h.
5. **Arrêt total** si tout le budget perd 30 % depuis son plus haut : il vend tout et attend que tu le relances.
6. **Actus** : une mauvaise nouvelle sur un placement bloque ses achats 6 h ; sur tout le marché (ou un post
   de Trump à risque), tous les achats 2 h. Une actu ne fait jamais acheter.
7. Les actions ne s'achètent et ne se vendent que quand la bourse US est ouverte (15 h 30 – 22 h, heure de Paris).

## Lancer l'appli

Ouvre PowerShell dans ce dossier et tape `npm.cmd start`,
puis va sur http://localhost:3000. Le bot tourne tant que cette fenêtre est ouverte et que le PC est allumé.

## Mettre 100 € réels

Le bot passe ses ordres sur **tes** comptes, avec des clés que **tu** crées et colles dans `.env`.
Cryptos et bourse sont deux comptes séparés : tu peux n'en brancher qu'un. Pour 100 €, le plus simple est de
commencer par **Coinbase seul** (cryptos) : le bot y achète toutes les cryptos qu'il analyse et que Coinbase propose en USDC.

### Cryptos : Coinbase

1. Ouvre un compte sur coinbase.com et valide ton identité.
2. Dépose 100 € (virement ou carte), puis **convertis-les en USDC** dans Coinbase : le bot achète et vend en USDC.
3. Crée une clé API sur https://portal.cdp.coinbase.com (« API Keys ») : algorithme **ECDSA**, permissions **View** et **Trade**.
   Ne coche **jamais** « Transfer » : sans elle, même avec la clé, personne ne peut sortir l'argent de ton compte.
4. Copie `.env.example` en `.env`, colle le nom de la clé et la clé privée (sur une seule ligne, retours à la ligne remplacés par `
`).
5. Relance l'appli. La bannière devient rouge : « ARGENT RÉEL connecté · désarmé ». Dans Réglages, vérifie que
   ton solde USDC s'affiche.
6. Mets le budget à 100 € sur l'accueil, puis arme le bot dans Réglages en écrivant la phrase demandée.
   Le bouton « Désarmer » arrête tout nouvel ordre à tout moment.

### Bourse : Alpaca (optionnel)

Alpaca est disponible en France. Crée un compte sur alpaca.markets, teste d'abord avec le compte **Paper** (argent fictif),
puis mets les clés Live et `ALPACA_LIVE=true` dans `.env`. Dépose l'argent chez Alpaca toi-même (en dollars).
Avec Coinbase + Alpaca branchés, les cryptos passent par Coinbase et les actions par Alpaca.

Tes clés restent dans `.env` sur ton PC. L'appli ne les affiche jamais et n'écoute que sur ton PC.
Le bot ne tourne que si le PC est allumé et l'appli lancée (`Lancer Claude Bot.cmd`).

## Sécurité Coinbase (même PC éteint)

Avec Coinbase branché et le bot armé, à chaque achat de crypto le bot pose aussi chez Coinbase un **ordre stop**
au seuil de vente (−20 % du plus haut). Cet ordre est chez Coinbase : il vend même si ton PC ou le serveur est éteint.
Quand le prix monte d'au moins 2 %, le bot remonte l'ordre. S'il a vendu pendant une absence, le bot le voit au
redémarrage et replace l'argent. Désarmer le bot laisse les ordres stop en place (ta protection reste active).

Limites : c'est un ordre « stop-limite » avec 5 % de marge. Dans un krach très brutal (plus de 5 % sous le seuil
d'un coup), il peut ne pas être exécuté ; le bot vendra alors au marché dès qu'il tourne. Pas d'équivalent pour les
actions (Alpaca n'accepte pas ces ordres sur des fractions d'action) : là, seul le serveur en ligne protège.

## Faire tourner le bot 24 h/24 sur un serveur

Le bot tourne alors même PC éteint, et tu ouvres l'appli depuis ton téléphone, en privé.

1. **Loue un petit serveur** (environ 4 à 6 € par mois) : par exemple Hetzner « CX22 » ou OVH « VPS ».
   Choisis **Ubuntu 24.04**. Tu reçois une adresse IP et un mot de passe root.
2. **Crée un compte Tailscale** (gratuit) sur tailscale.com, et installe l'appli Tailscale sur ton téléphone
   et ton PC, connectée au même compte. C'est ce qui rend l'appli visible **seulement** par tes appareils.
3. **Sur ton PC**, double-clique sur `claude-bot/deploy/envoyer.cmd`. Il demande l'IP, puis le mot de passe du serveur
   (plusieurs fois). Il envoie le bot, tes clés `.env` et l'installe.
4. À la fin, il affiche un lien Tailscale : ouvre-le et connecte-toi avec ton compte Tailscale.
   Le script affiche ensuite l'adresse de l'appli, du type `https://nom-du-serveur.xxxx.ts.net`.
5. Ouvre cette adresse sur ton téléphone (Tailscale allumé). Tu peux l'ajouter à l'écran d'accueil.
6. **Arrête le bot sur ton PC** (ferme la fenêtre noire) et ne le relance plus avec les mêmes clés :
   sinon deux bots passent des ordres en même temps.

Pour mettre le serveur à jour après une modification : relance `envoyer.cmd` (l'état du bot sur le serveur est gardé).
Voir ce que fait le bot sur le serveur : `ssh root@IP` puis `journalctl -u claude-bot -f`.

## À savoir avant de mettre de l'argent

- Les notes viennent du passé (environ 75 jours pour les cryptos, 6 mois pour la bourse). Elles ne garantissent rien pour la suite.
  Une marge d'erreur plus grande que la note veut dire que le résultat peut très bien être négatif.
- La vente à −20 % n'est pas garantie à −20 % : un trou brutal (nuit, week-end pour les actions) peut faire
  vendre plus bas.
- Sur de petits montants, Coinbase prend jusqu'à environ 1,2 % par ordre (achat et vente). Avec Coinbase branché, le bot compte
  ces 1,2 % dans ses notes, donc moins de placements passent. Les impôts sur les gains (en France, à déclarer) sont pour toi.
- Ce bot est un outil automatique, pas un conseil en investissement. Ne mets que de l'argent que tu peux perdre.

## Fichiers

- `lib/bot.js` : les règles ci-dessus · `lib/strategies.js` : les 7 stratégies et les tests sur l'historique
- `lib/brokers.js` : simulation et Alpaca · `lib/data.js` : prix (Coinbase, Yahoo), actus, baleines
- `data/state-v2.json` : l'état du bot (supprime-le pour repartir de zéro)
