Je veux créer un graph de connaissances générique pour centraliser toutes mes informations personnelles.
Les entités usuels déjà existantes seront recherché sur wikidata en sparql, et référencés dans la nouvelle DB; utilise l'api wikidata pour le moment, mais un serveur local qlever avec wikidata sera fournit à terme.
Stocke les nouvelles données créées sur un serveur de graph dédié (qlever ? oxigraph ? dgraph ? propose une solution adaptée). Garde en cache local le détail de tous les objets wikidata déjà interrogés pour éviter de harceler les serveurs.

Fait un éditeur de graph très générique basé sur une stack d'action. L'IHM est grosssièrement décrite dans les schéma knl_ui.excalidraw. Elle comprend une vue principale faite de multiples panels et une barre d'outils en bas (vue prec/suivant, pallette) fixe en dessous.
Les différents panneaux sont :

* palette d'action: liste tout ce qu'il est possible de faire ou montrer façon palette visual studio code. Des icones et couleurs identifie les différents type de catégorie d'action (view change, stackable operation, direct stack operation ). Fournit une recherche parmis les actions
    -Show selection
    -Show stack
    -Show search
    -Show favorites
    -Show nav history
    -Show stack history

    -Remove favorite
    -Add to favorite
    -Add link
    -Remove link
    -Add justification
    -Apply stack (if possible)

    -Add selection to stack
    -Clear stack
    -Restore last
    -Create new and add to stack
    -Remove last from stack
    -Undo
    -Redo
    ... (n'hésite pas à suggérer d'autres)
* recherche dans les noeuds (last used first) Favorites puis stack puis navigation puis wikidata. Lors d'un click le noeud est étendu pour afficher des détails est être sur d'avoir choisi le bon, si reclické il est ajouté à la séection courante
* historique au choix (navigation, objets stack, favoris). chaque noeud pouvant être étendu comme la recherche
* stack d'action : pour préparer les modifications du graph (réellement effectué sur action apply), les actions s'empilent de bas en haut, en cas d'erreur un message est affiché expliquant le pb (relation déjà existante, opération manquante, autres erreurs ...). Peut être réordonné par drag-n-drop
* selection courante: affiche les détails plus les noeuds arrivants et partant dans deux colonnes (chaque noeud pouvant être étendu comme la recherche). Permet de le rajouter à la stack
* documentation

Des raccourcis vers les fonction utiles sont présent sur les différents panneaux (voir sketchs excalidraw)
L'IHM doit fonctionner principalement sur mobile (mais aussi supporter le desktop).
Fait quelque chose de pensé pour les smartphone android, de joli, ergonomique et harmonieux . Supporte les thèmes clair et sombre (défaut auto déterminé par le système). Supporte le français et l'anglais (auto-déterminé par le système).

Utilise du react typescript vitejs standard, respecte les bonnes pratiques.
Pas besoin de backend hormis le serveur de graph, fait les requêtes vers la db directement depuis le client web. Ne te préocuppe pas d'authentification pour le moment, si le serveur est accessible c'est bon. Permet de configurer l'adresse du serveur (par défaut localhost:9050).
Fournit un dockerfile et compose
Fournit la github ci pour tester le build, les docker et déployer sur github pages
git commit et push après chaque prompt
écrit un README avec le détail d'utilisation du logiciel
rebuild et relance également la stack docker compose locale après chaque prompt

pose moi des questions pour bien clarifier ce qui n'est pas clair avant de commencer à implémenter
