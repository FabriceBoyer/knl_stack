# KNL Stack

Éditeur de graphe de connaissances personnel, pensé pour le téléphone. Les entités qui existent déjà viennent de Wikidata ; tes propres nœuds et liens vont dans ton serveur [Oxigraph](https://github.com/oxigraph/oxigraph). Toute modification se prépare dans une **pile d'actions**, puis s'applique d'un coup.

## Démarrer

L'application a besoin d'un serveur Oxigraph à toi : il n'y en a pas de commun. Quand aucun ne répond, la page **Ton serveur de graphe** explique comment en installer un seul, avec Docker ou Python ; elle s'ouvre d'elle-même à la première visite, puis par « Que faire ? » dans le bandeau. Ce qui suit installe l'interface et le graphe ensemble.

```bash
docker compose up -d --build
```

| Service | Adresse | Rôle |
| --- | --- | --- |
| Interface | http://localhost:9051 | L'application web |
| Graphe | http://localhost:9050 | Oxigraph (SPARQL), données dans le volume `graph-data` |

L'application vise par défaut `https://oxigraph.tail100e32.ts.net/`. Pour utiliser le graphe de cette pile Docker, saisis `localhost:9050` (ou `/db`) dans **Réglages → Serveur de graphe**.

Relance la même commande après chaque mise à jour du code : les données sont conservées. `docker compose down -v` les **efface**.

Variables facultatives, dans un fichier `.env` :

| Variable | Défaut | Effet |
| --- | --- | --- |
| `KNL_WEB_PORT` | `9051` | Port de l'interface |
| `KNL_GRAPH_PORT` | `9050` | Port du graphe |
| `ANTHROPIC_API_KEY`, `OWNCLOUD_…` | | [Import de documents](#importer-un-document) |
| `KNL_BIND` | `127.0.0.1` | Interface réseau ; `0.0.0.0` ouvre l'accès à tout le réseau local |

## Utiliser depuis le téléphone (HTTPS)

L'application est publiée sur https://fabriceboyer.github.io/knl_stack/. Avec le serveur par défaut, il suffit que l'appareil soit connecté au réseau Tailscale. La suite concerne une autre installation.

Sur le téléphone, `localhost` désigne le téléphone. Il faut donc une adresse HTTPS vers la machine qui fait tourner Docker. Le conteneur web relaie aussi le graphe sous `/db` : **un seul tunnel suffit**.

Exemple avec [Tailscale](https://tailscale.com/kb/1312/serve), installé sur les deux appareils :

```bash
tailscale serve --bg 9051
```

1. Ouvre l'adresse `https://…ts.net` affichée.
2. Dans **Réglages → Serveur de graphe**, saisis `/db` et enregistre.
3. Dans Chrome, « Ajouter à l'écran d'accueil » donne une icône et le plein écran.

La version GitHub Pages fonctionne avec le même tunnel : saisis `https://…ts.net/db` comme serveur. Sans tunnel, elle n'atteint qu'un serveur situé sur la même machine que le navigateur, et Chrome peut demander l'autorisation d'accéder au réseau local.

> **Sécurité.** Il n'y a aucune authentification : qui atteint le serveur peut lire et modifier toutes tes données. Garde le tunnel privé (Tailscale *Serve*, pas *Funnel*). De plus, le CORS est ouvert pour permettre l'usage depuis GitHub Pages : tant que le graphe tourne, une page web visitée sur la même machine peut tenter de l'interroger. Si tu n'utilises que `/db`, retire `--cors` de `compose.yaml`.

## Mode d'emploi

### La pile d'actions

Elle se lit **de bas en haut** : les éléments d'abord, puis l'opération qui les utilise.

```
Ajouter une justification   ← 6
E-mail du 12 mars           ← 5
Ajouter un lien             ← 4
ACME                        ← 3  objet
employeur (P108)            ← 2  propriété
Alice                       ← 1  sujet
```

- La pile est vérifiée en direct. L'élément fautif est encadré et le problème expliqué ; sinon, les effets sont résumés en clair.
- **Appliquer** écrit tout en une transaction, ou rien. **Annuler** défait aussi une pile déjà appliquée, tant que la page n'est pas rechargée.
- Touche un élément pour le déplier, puis « Dupliquer » pour en mettre une copie en haut de la pile. Un champ à compléter s'ouvre dans le formulaire.
- Appui long puis glisser pour réordonner (poignée et flèches au clavier).
- « Créer et empiler » prépare un nœud ou une propriété à toi ; il n'est créé qu'à l'application.
- Pour justifier ou supprimer un lien existant, déplie-le dans la sélection et empile le lien entier.
- « Supprimer un nœud » supprime aussi ses liens et les justifications qui le citent. Les dates, heures, montants et délais qui ne servent plus à rien partent avec lui, sauf s'ils sont en favori ; l'aperçu les cite, et ils sont recréés si un modèle ou une ancienne pile en a besoin.
- L'aperçu montre aussi les autres nœuds qui resteraient sans aucun lien. Touche ceux à supprimer aussi ; les autres restent dans le graphe.

Les liens Wikidata sont en lecture seule, mais tu peux attacher tes propres liens à toute entité Wikidata.

Les boutons suivent l'ordre du travail : **Ajouter** des éléments, les utiliser dans des **Opérations**, puis **Organiser**. Sur téléphone, un seul groupe est affiché ; il passe de lui-même à « Opérations » quand un sujet, une propriété et un objet sont empilés. Annuler, Rétablir, Retirer, Vider et Appliquer restent toujours en bas.

### Les modèles

« Partir d'un modèle » ajoute des éléments à la pile et ouvre un formulaire avec les champs à compléter. Rien n'est écrit dans le graphe : tu relis la pile, puis tu l'appliques toi-même. Un champ facultatif laissé vide est ignoré. Modèles fournis : rendez-vous simple ou détaillé, note de journal, argent qu'on me doit, emprunt, idée, activité faite, tâche, personne rencontrée, dépense, chose à voir ou lire, lieu à retenir.

**Enregistrer la pile comme modèle** garde ta pile sous un nom, dans le graphe. Coche les éléments à redemander à chaque fois ; les autres restent fixes. Réutiliser un nom remplace le modèle ; la corbeille le supprime.

### Importer un document

**Importer un document** (menu Actions, Modèles ou pile vide) accepte un PDF ou une photo, 25 Mo au plus.

1. Choisis le fichier. Un fichier déjà importé est reconnu à son contenu, même renommé.
2. Fais-le lire, au choix :
   - **Passer par l'appli Claude, sans clé** : copie la demande préparée, colle-la dans une nouvelle conversation, puis rapporte la réponse avec **Coller la réponse**. Le texte du PDF est extrait sur l'appareil et inclus ; pour une photo ou un scan, joins le fichier à la conversation.
   - **Faire lire par l'API Claude**, si une clé est configurée : sans copier-coller, mais payant à l'usage.
   - **Remplir à la main** : rien n'est envoyé à Anthropic.
3. Vérifie le résultat, décoche les sujets inutiles, puis **Ranger et empiler** : le fichier est copié dans ownCloud et la pile est préparée.
4. Corrige les champs du formulaire ; ceux dont Claude doute portent « à vérifier ». Vider un champ facultatif retire son lien.
5. **Appliquer** écrit dans le graphe, comme pour toute pile.

Le document devient un nœud (facture, ordonnance, contrat…) et chaque sujet qui en découle (paiement, rendez-vous, traitement…) un autre, dont les liens sont justifiés par le document. Une personne ou un organisme déjà présent dans ton graphe sous le même nom est réutilisé ; sinon un organisme, un lieu ou un médicament est cherché sur Wikidata. Le bouton « Ouvrir le document » de la sélection ouvre l'original.

La réponse attendue est un bloc JSON : `kind`, `title`, `details`, `facts` (`name`, `value`, `uncertain`), `subjects` (mêmes champs) et `warnings`. La demande copiée décrit ce format et les valeurs admises ; tout ce qui n'y correspond pas est ignoré. Elle peut aussi contenir les noms et descriptions des 300 derniers nœuds de ton graphe, pour que Claude reprenne les noms existants : décoche l'option pour ne pas les partager.

Supprimer le nœud ne supprime pas le fichier dans ownCloud. Un fichier rangé dont la pile n'est jamais appliquée y reste aussi.

**Configuration.** Les clés ne vont jamais dans le dépôt. Deux façons de faire, au choix :

**A. Dans l'application** (suffit pour GitHub Pages, sans Docker). Dans **Réglages → Import de documents**, saisis :

- l'**utilisateur** ownCloud et un **jeton ou mot de passe d'application** (voir ci-dessous), de préférence d'un compte dédié ;
- la **clé API Claude**, seulement pour éviter le copier-coller : créée sur [platform.claude.com](https://platform.claude.com), payante à l'usage, avec de préférence une limite de dépense.

« Enregistrer et vérifier » teste ownCloud. Ces accès restent dans le stockage local de ce navigateur, à saisir sur chaque appareil ; « Oublier les clés » les efface.

*ownCloud Infinite Scale (oCIS).* Active les jetons d'application et autorise la page, dans les variables d'environnement du service :

```yaml
OCIS_ADD_RUN_SERVICES: "auth-app"
PROXY_ENABLE_APP_AUTH: "true"
OCIS_CORS_ALLOW_ORIGINS: "https://ton-owncloud.example,https://fabriceboyer.github.io"
```

Relance le service, puis crée un jeton. Sans `--expiration`, il expire au bout de 72 h ; `8760h` fait un an.

```bash
docker compose exec ocis ocis auth-app create --user-name=UTILISATEUR --expiration=8760h
```

*ownCloud 10.* Crée le mot de passe d'application dans Paramètres → Sécurité, et ajoute l'adresse de la page aux domaines CORS au même endroit, ou dans `config.php` :

```php
'cors.allowed-domains' => ['https://fabriceboyer.github.io'],
```

**B. Dans le conteneur Docker**, qui relaie alors les requêtes : les clés ne sont pas dans le navigateur, et ownCloud n'a rien à autoriser. Le fichier `.env` n'est lu que par Docker, sur sa machine ; GitHub Pages ne le voit pas.

```bash
cp .env.example .env
```

Renseigne `OWNCLOUD_USER` et `OWNCLOUD_PASSWORD`, et `ANTHROPIC_API_KEY` si tu en as une, puis :

```bash
docker compose up -d --build
```

Depuis GitHub Pages, indique l'adresse HTTPS du conteneur dans **Réglages → Relais**. Si l'interface vient du conteneur, il n'y a rien à saisir. Le conteneur doit pouvoir joindre ownCloud : si son adresse `ts.net` n'est pas résolue depuis Docker, active MagicDNS sur la machine hôte, ou donne une autre adresse dans `OWNCLOUD_URL`.

> **Sécurité.** Avec A, qui utilise ton navigateur déverrouillé peut lire les clés ; tes autres sites publiés sous `fabriceboyer.github.io` partagent aussi ce stockage. Avec B, quiconque atteint le conteneur peut utiliser la clé, ajouter des documents et lire ceux dont il connaît l'adresse : garde-le privé, comme le graphe. Les autres sites web y sont refusés ; `KNL_APP_ORIGIN` désigne le seul site extérieur autorisé.

### Réutiliser une pile appliquée

**Historique → Appliquées** garde les 30 dernières piles. « Réempiler » remet la pile entière au-dessus de la pile en cours, sans l'appliquer. Ce qu'un modèle a créé sous un nom (rendez-vous, note, dépense…) devient un nouveau nœud s'il existe toujours ; les autres éléments sont réutilisés. Pour une pile faite à la main, les liens déjà présents dans le graphe sont signalés comme tels.

### Les nœuds spéciaux

« Moi », la date du jour, la date et l'heure, un montant et ta position s'empilent depuis les actions. Leur identifiant dépend de leur valeur : le même jour donne toujours le même nœud, créé la première fois puis réutilisé. Sélectionne un jour pour voir ce qui s'y rattache . « Moi » peut être renommé comme tout nœud personnel. La position exige HTTPS (ou localhost) et ton accord dans le navigateur ; elle n'est envoyée qu'à ton serveur.

### Chercher dans d'autres sources

Par défaut, la recherche interroge ton graphe et Wikidata. Le menu **Source** en propose d'autres, une à la fois :

| Source | Service | Recherche par |
|---|---|---|
| **Adresses et lieux** | OpenStreetMap | adresse, commerce, lieu |
| **Entreprises** (françaises) | Annuaire des Entreprises, service de l'État | nom, SIREN, SIRET |
| **Livres** | Open Library | titre, auteur, ISBN |
| **Produits alimentaires** | Open Food Facts | nom, code-barres |

**Scanner un code-barres** (menu Actions, ou « Scanner » à côté de la recherche de livres et de produits) lit le code avec l'appareil photo et lance la recherche : Open Library pour un ISBN, Open Food Facts pour le reste. La lecture se fait sur l'appareil ; seul le numéro est envoyé. Le navigateur exige une adresse en HTTPS (ou `localhost`).

Les mêmes sources sont à la fin des choix, sous « Chercher ailleurs », dans les formulaires des modèles et dans la vue Texte.

- Rien n'est envoyé à ces services avant ton appui : leurs règles limitent le nombre de recherches et interdisent parfois d'en faire pendant la frappe.
- Ce que Wikidata connaît sous le même identifiant (SIREN, Open Library) ou par le lien d'OpenStreetMap donne l'entité Wikidata. Le reste donne un nœud à créer ; il n'entre dans ton graphe que si tu l'empiles et appliques. Les produits alimentaires donnent toujours un nœud à créer.
- Le même résultat redonne toujours le même nœud. Sa sélection propose sa page d'origine et, si sa position est connue, « Y aller », qui ouvre l'application de navigation.
- La sélection d'un lieu venu d'OpenStreetMap affiche ses **infos pratiques** : horaires, téléphone, site web, accès en fauteuil roulant… Elles sont lues en SPARQL sur QLever (`osm-planet`), ou sur Sophox s'il ne répond pas, et ne sont pas copiées dans ton graphe. Pour un lieu de Wikidata, le bouton « Horaires et contact » les demande.
- OpenStreetMap et Open Food Facts sont sous licence ODbL : cite-les si tu publies ces données.

### Chercher par proximité

Dans la recherche, **Par proximité** trouve des entités par leurs liens plutôt que par leur nom. Donne une ou plusieurs entités de départ : par leur nom, depuis la sélection, depuis la pile, ou avec « Chercher autour » sur une ligne dépliée.

- **Mon graphe** : les entités à un ou deux liens. Celles qui touchent le plus d'entités de départ passent en tête, puis les liens directs, puis les détours les plus parlants. Un détour par une entité liée à tout, comme une nature (P31), compte peu.
- **Wikidata** : les entités liées directement aux entités de départ qui viennent de Wikidata, dans la limite de 500 liens entrants pour chacune.
- Chaque ligne dit pourquoi elle est là : « Bob · employeur », ou « Alice · via ACME ». Dates et montants servent de passage sans être listés.

### Les vues : calendrier, journal, personnes, table, texte

Le panneau **Vues** réunit les vues spécifiques ; celle affichée se choisit en haut, et chaque appareil retient la sienne.

Le **calendrier** montre les nœuds dont la nature (P31) est « rendez-vous » (Q2380882), à leur date (P585) ou à leur début (P580). L'heure est un nœud séparé (« heure de début », « heure de fin », propriétés personnelles) : le nœud du jour rassemble ainsi tout ce qui s'y passe. L'heure est celle de l'horloge locale, sans fuseau. Sans heure, le rendez-vous dure la journée. Touche une heure libre pour préparer un rendez-vous à cette heure, un jour pour l'ouvrir, un rendez-vous pour voir ses liens.

- Les rendez-vous créés avant cette séparation restent affichés. Le calendrier propose alors de préparer une pile qui sépare leur jour et leur heure.
- Sans heure de fin, un rendez-vous est dessiné sur une heure, avec un bord pointillé.
- La récurrence (P2257 : jour, semaine, mois ou année) affiche toutes les répétitions. Elles ne sont pas écrites dans le graphe : modifier le rendez-vous les modifie toutes. Un mois sans 31 est sauté pour un rendez-vous du 31.
- Pour un rendez-vous récurrent, un dernier jour (P582) plus éloigné que la période marque la fin de la série.

Le **journal** montre, jour par jour, tout ce qui est lié à une date, quelle que soit la propriété : rendez-vous, notes avec leur texte, dépenses, activités, idées, échéances… Une répétition ne s'affiche que les jours qui contiennent autre chose, et aujourd'hui. Les jours à venir sont repliés en haut. Le grand numéro mène au nœud du jour.

La vue **Personnes** rassemble tout ce qui est connu de quelqu'un : ses liens (employeur, téléphone, lieu de rencontre…), puis ses idées, activités, rendez-vous, tâches, dettes, envies, notes, dépenses et autres liens. Elle s'ouvre sur « Moi » ; le bouton « Changer » donne la liste des autres.

- Une personne est un nœud de nature « être humain » (Q5), ou un nœud sans nature cité comme tel : participant, auteur, débiteur, prêteur, parent, conjoint…, ou qui a un employeur, un métier, une date de naissance…
- Ta page montre aussi ce qui n'est attribué à personne : une idée ou une activité datée est la tienne, sauf si elle a un auteur (P50 ou P170). Un nœud daté dont la nature n'est pas reconnue est rangé dans les activités.
- Touche le titre d'un bloc pour le replier ou le déplier, ou « Tout replier ». Le choix vaut pour toutes les personnes et reste sur l'appareil.
- Depuis la page d'une personne, « Idée » la met comme auteur et « Activité » comme participante.

La vue **Table** montre uniquement ce que tu as ajouté au graphe, un triplet par ligne : tes liens (avec leurs justifications), les descriptions de tes nœuds, et le nom de ceux qui n'ont encore aucun lien. Les favoris, historiques, piles et les données de Wikidata n'y sont pas.

- Filtre par texte (nom ou identifiant, sans accent ni majuscule nécessaires) et par propriété, et trie par sujet, propriété, objet ou date d'ajout. Dates et montants se trient par valeur. Les cellules identiques de la colonne triée sont regroupées.
- Touche une cellule pour ouvrir le nœud, filtrer sur cette valeur, ou empiler le nœud ou le lien entier.
- « Nœuds isolés » ne garde que les nœuds sans aucun lien, ni comme justification. « Supprimer » met leur suppression dans la pile, à vérifier avant d'appliquer.
- « Exporter en CSV » enregistre les lignes filtrées, avec noms et identifiants.

La vue **Texte** transforme un morceau de texte en pile.

1. Écris ou colle le texte, puis « Choisir les mots ».
2. Touche un mot. Touche le mot voisin pour étendre le choix, un mot au bord pour le réduire. Les noms de ton graphe, les dates, les heures et les montants sont soulignés : un appui les prend en entier.
3. Choisis l'entité ou la relation trouvée dans ton graphe ou sur Wikidata, corrige la recherche si le mot ne suffit pas (« travaille » → « employeur »), ou crée-la.
4. Le choix remplit le premier emplacement libre du lien : sujet, propriété ou objet. Touche un emplacement vide pour chercher ce que le texte ne dit pas.
5. « Empiler le lien » l'ajoute à la pile et garde le sujet pour le suivant. « Empiler les éléments choisis » les ajoute dans l'ordre du texte, sans opération.

Touche un mot déjà converti pour le placer ailleurs, l'empiler seul, le changer ou le retirer. Le texte et les choix restent sur l'appareil. Une date en chiffres se lit jour d'abord.

Les boutons de création préparent une pile, comme les modèles : l'élément apparaît une fois la pile appliquée.

### Les rappels

Un rendez-vous peut avoir un ou plusieurs rappels : propriété personnelle « rappel » vers un délai (`Nr15`, de valeur `PT15M`). Ils se choisissent dans les modèles de rendez-vous, ou plus tard avec le bouton « Rappel » de la sélection. Pour un rendez-vous sans heure, le délai se compte depuis 9 h.

- **Application ouverte**, même en arrière-plan : le rappel s'affiche en haut, et en notification si tu l'as autorisée dans les Réglages (HTTPS nécessaire). Le téléphone peut toutefois endormir une page en arrière-plan.
- **Application fermée** : rien ne peut sonner, faute de serveur d'envoi. Les rappels des dernières 24 h apparaissent à la réouverture.
- **À coup sûr** : « Vers l'agenda » (un rendez-vous) ou « Exporter les rendez-vous à venir » (Réglages) produit un fichier `.ics` à ouvrir avec l'agenda du téléphone, où les rappels deviennent des alarmes. C'est une copie : exporte de nouveau après une modification.

### L'auto-description

La description d'un objet personnel commence par ton texte et continue avec ses liens sortants : « Ami de fac · être humain · employé(e) par : CNRS ». Elle est calculée à l'affichage, donc toujours à jour, et n'est pas écrite dans le graphe. La case « Auto-description », cochée par défaut, se trouve sous la description ; décochée, elle ajoute `knl:autoDescription false` au nœud. Dans les listes qui montrent déjà un lien (journal, page d'une personne), il n'est pas répété.

### Les panneaux

| Panneau | Contenu |
| --- | --- |
| Recherche | Par le nom ou par proximité. Favoris, puis pile, navigation, ton graphe et Wikidata, du plus récent au plus ancien. Premier appui : détails ; second : sélection |
| Sélection | Détails du nœud, puis ses liens entrants et sortants : « Mes liens » d'abord, dans un bloc à part, « Wikidata » ensuite. Le titre « Wikidata » ouvre la page de l'entité |
| Pile | Les modifications en préparation, et toutes les opérations , en trois groupes : Ajouter, Opérations, Organiser |
| Historique | Favoris, navigation, objets empilés et 30 dernières piles appliquées, avec un filtre ; la croix retire un élément de l'historique, sans toucher au graphe |
| Vues | Au choix : calendrier de tes rendez-vous, journal de chaque jour, tout ce qui est connu d'une personne, table de tes triplets, ou pile à partir d'un texte |
| Documentation | L'aide, dans l'application |
| Réglages | Serveurs, langue, mode clair ou sombre, couleurs (six thèmes, propres à chaque appareil), cache, export, version et rafraîchissement de l'interface |

Si une ancienne version reste affichée après une mise à jour, **Réglages → Rafraîchir l'interface** recharge la dernière en ignorant le cache du navigateur, sans toucher à tes données.

Glisse latéralement ou utilise les flèches du bas pour changer de panneau. Un écran large en affiche deux à quatre côte à côte. Le bouton **Actions** ouvre la palette, où les dernières actions utilisées passent en tête.

| Raccourci | Effet |
| --- | --- |
| `Ctrl K` | Palette d'actions |
| `/` | Recherche |
| `↑` `↓`, `Entrée` | Parcourir une liste (en boucle), déplier puis sélectionner |
| `Ctrl Entrée` | Appliquer la pile |
| `Ctrl Z`, `Ctrl Maj Z` | Annuler, rétablir |

### Sauvegarder et restaurer

L'action **Exporter mon graphe** télécharge tout au format N-Quads. Pour restaurer :

```bash
curl -X POST http://localhost:9050/store -H 'Content-Type: application/n-quads' --data-binary @knl-2026-01-01.nq
```

## Fonctionnement

### Où sont les données

| Donnée | Emplacement |
| --- | --- |
| Nœuds, liens, justifications | Oxigraph, graphe par défaut |
| Favoris, historiques, modèles, pile en cours, dernières actions | Oxigraph, graphe `urn:knl:graph:app` ; partagés entre appareils |
| Cache Wikidata | IndexedDB du navigateur, sans expiration |
| Réglages, liste d'annulation | Navigateur |

Si deux appareils modifient la pile en même temps, la dernière écriture gagne. Un appareil relit l'état commun quand il revient au premier plan.

### Modèle RDF

Les liens suivent la forme de Wikidata : un triplet direct, facile à interroger, et un nœud *déclaration* qui porte les justifications.

```turtle
<urn:knl:entity:Nalice> wdt:P108 <urn:knl:entity:Nacme> ;
                        p:P108   <urn:knl:statement:s1> .
<urn:knl:statement:s1>  a wikibase:Statement ;
    ps:P108 <urn:knl:entity:Nacme> ;
    knl:subject … ; knl:property wd:P108 ; knl:object … ;
    prov:wasDerivedFrom <urn:knl:reference:s1-Nmail> .
<urn:knl:reference:s1-Nmail> a wikibase:Reference ; pr:P248 <urn:knl:entity:Nmail> .
```

Un document importé porte `knl:file` (chemin dans le dossier ownCloud) et `schema:encodingFormat` ; son identifiant `Nf…` vient de l'empreinte SHA-256 du fichier.

Un nœud venu d'une autre source porte un lien `skos:exactMatch` vers sa page et, pour un lieu ou une entreprise, sa position (`geo:asWKT`). Son identifiant vient de celui de la source : `No…` OpenStreetMap, `Nc…` SIREN, `Nb…` Open Library, `Ng…` code-barres. Dans le graphe de QLever pour OpenStreetMap, les adresses des pages servent d'identifiants.

Les nœuds spéciaux portent en plus une valeur typée (`rdf:value` : `xsd:date`, `xsd:dateTime`, `xsd:decimal` avec `knl:unit`, ou `geo:wktLiteral`), utilisable dans des filtres SPARQL. Quand Wikidata n'a pas la propriété voulue (créancier, débiteur, montant, échéance…), les modèles créent une propriété personnelle.

Les libellés des entités Wikidata utilisées sont copiés, pour que le graphe reste lisible seul. **Pourquoi Oxigraph** : SPARQL 1.1 en lecture et écriture, transactions, persistance et CORS intégrés. QLever vise surtout de très gros graphes en lecture, et Dgraph ne parle pas SPARQL.

### Wikidata et QLever

La recherche et les détails passent par l'API Wikidata, les liens entrants par SPARQL. Chaque réponse est mise en cache ; deux requêtes au plus partent à la fois vers chaque service, et ce service est laissé au repos s'il demande une pause. Les liens entrants arrivent par 50, puis 500 avec « Voir plus ». « Relire la sélection sur Wikidata » rafraîchit une entité.

Un serveur QLever local peut déjà remplacer le point d'accès SPARQL dans les réglages. Pour lui confier aussi la recherche et les détails, il faudra écrire une autre implémentation de l'interface `WikidataSource` (`src/core/wikidata.ts`).

## Développer

Node 22 ou plus.

```bash
npm ci
```

```bash
docker compose up -d graph
```

```bash
npm run dev
```

`npm test` exécute le moteur de pile contre un vrai Oxigraph en mémoire ; `npm run lint` et `npm run build` complètent la vérification.

| Dossier | Rôle |
| --- | --- |
| `src/core` | Modèle, RDF, moteur de pile, accès aux graphes ; sans React |
| `src/state` | État de l'application, réglages, liste des actions |
| `src/ui` | Panneaux et styles |
| `src/i18n` | Textes français et anglais |

Pour ajouter un modèle fourni, complète `BUILT_IN` dans `src/core/templates.ts`. Pour ajouter une action, ajoute une entrée dans `src/state/actions.ts` : palette et documentation la reprennent.

### Déploiement

La CI vérifie le code et la pile Docker à chaque push. Sur `main`, elle publie ensuite sur GitHub Pages. À activer une fois : **Settings → Pages → Source : GitHub Actions**.
