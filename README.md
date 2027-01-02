# Aion2DpsMeter

### Le DPS meter AION 2 pensé pour les légions francophones

Un overlay DPS en temps réel pour **AION 2** (client PC Windows), en français dès le premier lancement, avec le suivi de progression, le PvP et les outils de légion qui manquent aux meters génériques.

[![Dernière version](https://img.shields.io/github/v/release/Neosimka/Aion2DpsMeter?label=version)](https://github.com/Neosimka/Aion2DpsMeter/releases/latest)
[![Licence GPL-3.0](https://img.shields.io/badge/licence-GPL--3.0-blue.svg)](LICENSE)
![Windows 10/11](https://img.shields.io/badge/Windows-10%2F11-0078D6)
![Français par défaut](https://img.shields.io/badge/langue-fran%C3%A7ais%20par%20d%C3%A9faut-2ea44f)

**[⬇️ Télécharger la dernière version](https://github.com/Neosimka/Aion2DpsMeter/releases/latest)** · [Nouveautés](changelog.json) · [Signaler un problème](https://github.com/Neosimka/Aion2DpsMeter/issues)

![Aion2DpsMeter en combat, thème Éther doré](docs/img/overlay-combat.svg)

*Aperçu de l'overlay en combat, thème Éther doré — données d'exemple.*

---

## Pourquoi un meter de plus ?

Parce que les meters existants répondent à « qui a fait le plus de dégâts ? », et que ce n'est pas la seule question d'une légion.

Aion2DpsMeter est né dans la légion **La Chevrerie**, pour répondre aussi à :

- *Est-ce que je progresse sur ce boss, semaine après semaine ?*
- *Qui m'a tué en PvP, avec quelle compétence ?*
- *Qu'est-ce qu'on a à faire aujourd'hui ?*
- *Notre run était-elle vraiment plus rapide que la précédente ?*

Le moteur de capture et de décodage vient d'[A2Tools DPS Meter](https://github.com/taengu/A2Tools-DPS-Meter) de taengu, sous licence GPL-3.0 — c'est la partie la plus fragile à chaque patch du jeu, et tout le mérite de ce travail leur revient. Aion2DpsMeter ajoute par-dessus la couche française et légion, et suit les correctifs d'A2Tools après chaque patch.

|  | A2Tools | Aion2DpsMeter |
|---|---|---|
| Moteur de capture et décodage | ✅ | ✅ (le même) |
| Langue au premier lancement | anglais | **français** : interface, compétences, monstres, fenêtre Npcap |
| Suivi de progression personnel | historique des combats | **Ma fiche** : courbe de ton DPS par boss |
| PvP | — | **onglet PvP** : kills, morts, qui t'a tué et avec quoi |
| Vie de légion | — | **Campement**, tuiles du jour, envois au site de la légion |
| Mises à jour | depuis A2Tools | **depuis ce dépôt**, jamais écrasé par A2Tools |
| Installation | — | cohabite avec A2Tools, sans l'écraser |

## Fonctionnalités

### En combat

- **DPS en temps réel**, joueur par joueur, dans un overlay transparent toujours au-dessus du jeu
- **Détail par compétence** : critique, attaque de dos, parade, coup parfait, double coup, plus colonnes optionnelles (blocage, endurance, régénération, esquive, résistance…)
- **Dégâts sur la durée (DoT)** suivis, et dégâts des invocations fusionnés avec leur propriétaire
- **Modes de cible** : Boss, Dernier coup, Toutes les cibles, Mannequin d'entraînement
- **Courbe DPS et timeline** du combat, **ping** affiché en direct
- **Classement plus juste** : le soin qu'un boss reçoit de ses aides ne compte pas comme des dégâts, et après un wipe, le nouvel essai ne démarre que lorsque le boss, revenu à ses PV pleins, est attaqué de nouveau — le coup d'un retardataire ne lance plus le chrono

### Après le combat

- **Historique automatique** des combats de boss, avec filtres qui indiquent combien de combats ils cachent
- **Ma fiche** : la courbe de ton DPS par boss, pour voir ta progression réelle plutôt qu'un chiffre isolé
- **Onglet PvP** : kills, morts, qui t'a tué, avec quelle compétence principale — et sa classe quand le jeu cache son nom, comme en Outland
- Les noms de tes coéquipiers restent **sur ton PC** dans l'Historique, et c'est désactivable dans *Paramètres › Confidentialité*

![Ma fiche : courbe de progression DPS par boss et suivi PvP](docs/img/ma-fiche.svg)

*Ma fiche : ta progression boss par boss, tes records et ton PvP — aperçu, données d'exemple.*

### Pour la légion

- **Campement** : les tuiles du jour et l'état de ta session au même endroit
- **Envois au site de la légion** enrichis : courbe des dégâts, boss final de la run et compétences principales de chacun — de quoi comparer les runs les plus rapides, les PV des boss et les builds
- Un combat refusé par le site est **renvoyé au lieu d'être perdu**
- **Overlay OBS sur un second PC** : le meter sert son affichage sur ton réseau local, à ajouter comme source navigateur dans OBS, avec le nom que tu veux montrer en stream

![Le Campement : tuiles du jour et réinitialisations](docs/img/campement.svg)

*Le Campement : ce qu'il reste à faire aujourd'hui — aperçu, données d'exemple.*

### Confort, au quotidien

- **Français dès le premier lancement**, avec un assistant qui te guide
- **Trois thèmes maison** : Éther doré (par défaut), Néon et Braise, plus les **noms fluo** aux couleurs de classe, en option
- Le meter **se colle aux bords de l'écran** quand tu le lâches à proximité, sur chaque écran, et sa mise en page tient dans une **fenêtre étroite**
- **Après un patch du jeu**, les barres de recharge ne gardent pas les anciennes durées : une nouvelle durée est suivie dès le deuxième lancer
- Les **données du jeu** (boss, compétences, noms) arrivent entre deux versions, dès qu'A2Tools les publie après un patch — pas besoin d'attendre un nouvel installateur pour que le contenu soit reconnu
- Si le meter voit des combats sans savoir lequel des joueurs est toi, il te le dit — *« Personnage non reconnu : butin non compté »* — au lieu de compter faux en silence

## Installer le meter

**Il te faut :** Windows 10 ou 11 (64 bits), AION 2 sur PC, et [Npcap](https://npcap.com/#download).

1. **Installe Npcap** depuis [npcap.com](https://npcap.com/#download). Coche **« Install Npcap in WinPcap API-compatible Mode »** et laisse **« Restrict to Administrators »** décoché. C'est l'étape qui fait échouer la plupart des installations quand elle est sautée.
2. **Télécharge le `.msi`** dans les [Releases de ce dépôt](https://github.com/Neosimka/Aion2DpsMeter/releases/latest) et installe-le. Ne télécharge le meter nulle part ailleurs.
3. **Lance Aion2DpsMeter**, puis AION 2. L'assistant du premier lancement te guide pour le reste.

Le meter demande les droits administrateur : c'est nécessaire pour lire le trafic réseau du jeu, comme pour tous les meters de ce type.

Aion2DpsMeter s'installe **à côté d'A2Tools sans l'écraser**, et ne va jamais chercher les mises à jour d'A2Tools : ses mises à jour viennent de ce dépôt.

## Ce qu'il faut savoir avant d'installer

En toute honnêteté, parce que tu as le droit de décider en connaissance de cause :

- Le meter **lit passivement le trafic réseau** du jeu sur ta machine, via Npcap. Il n'injecte rien dans le client et ne modifie aucun fichier du jeu.
- Passif ne veut pas dire autorisé : les outils tiers peuvent être contraires aux conditions d'utilisation de NCSoft. **Tu l'utilises à tes risques**, et aucun meter honnête ne peut te promettre le contraire.
- Le code est **public et sous GPL-3.0** : tu peux vérifier ce qu'il fait au lieu de nous croire sur parole.
- Vérifie tes réglages dans *Paramètres › Confidentialité* : c'est là que tu décides ce qui est conservé et ce qui peut être envoyé, notamment au site de la légion.

## Dépannage

**Le meter reste sur « Connexion… »**
Vérifie qu'AION 2 est lancé et que le meter a les droits administrateur. Si tu passes par un VPN ou un réducteur de ping, le meter détecte normalement l'adaptateur de bouclage tout seul.

**Mon nom n'apparaît pas, ou « Personnage non reconnu »**
Le meter n'a pas encore identifié lequel des joueurs est toi : ton butin et ton farm du jour ne sont pas comptés tant que ce n'est pas résolu. Reconnecte ton personnage avec le meter déjà lancé ; après un patch du jeu, mets le meter à jour, car le jeu déplace parfois cette information.

**Npcap est installé mais rien n'est capturé**
Réinstalle Npcap en cochant bien **« WinPcap API-compatible Mode »**, et en laissant **« Restrict to Administrators »** décoché.

**Un patch du jeu vient de sortir et quelque chose cloche**
C'est le moment fragile pour tous les meters. Les données du jeu arrivent entre deux versions, et les correctifs d'A2Tools sont fusionnés ici après chaque patch : vérifie d'abord que tu es sur la dernière version, puis [signale le problème](https://github.com/Neosimka/Aion2DpsMeter/issues) avec le boss ou le donjon concerné.

## Pour les développeurs

### Compiler une nouvelle version (GitHub Actions)

1. Ouvre l'onglet **Actions**.
2. Choisis « Aion2DpsMeter - Compiler l'installateur Windows ».
3. Clique sur **Run workflow**.

Au bout de 15 à 25 minutes, le `.msi` apparaît dans **Releases**, `latest.json` est mis à jour, et les meters déjà installés proposent alors la mise à jour. Pense à augmenter `version` dans `src-tauri/tauri.conf.json` et `package.json` à chaque nouvelle version.

### Récupérer les correctifs d'A2Tools (après un patch du jeu)

```bash
git fetch upstream
git merge upstream/main
```

### Compiler en local

Il te faut [Rust](https://rustup.rs/) (stable), [Node.js](https://nodejs.org/) 18+ et Npcap installé.

```bash
npm install
npm run tauri build
```

L'installateur MSI se trouve ensuite dans `src-tauri/target/release/bundle/msi/`.

## Crédits et licence

- **Moteur de capture et de décodage** : [A2Tools DPS Meter](https://github.com/taengu/A2Tools-DPS-Meter) de taengu et ses contributeurs. Leur README d'origine est conservé dans [README_A2TOOLS.md](README_A2TOOLS.md).
- Certains correctifs du parseur viennent de [Daevalog](https://github.com/Seralth/Daevalog), le fork GPL-3.0 de Seralth, crédités dans les commits concernés.
- **Licence [GPL-3.0](LICENSE)** : si tu distribues ce meter, le code doit rester public.
- Projet communautaire indépendant, sans affiliation avec NCSoft. AION 2 est une marque de NCSoft.

Le meilleur soutien : une étoile sur ce dépôt, un bug bien décrit, et un mot à ta légion si le meter t'a aidé. Et si tu veux soutenir le moteur dont tout ceci dépend, c'est du côté d'[A2Tools](https://github.com/taengu/A2Tools-DPS-Meter) que ça se passe.

---

*In English: Aion2DpsMeter is a French-first AION 2 DPS meter and combat tracker for Windows — real-time damage overlay, per-skill breakdown, boss fight history, personal progression per boss, PvP tracking and legion tools, built on the open-source A2Tools engine (GPL-3.0). Download the latest release above; Npcap is required.*
