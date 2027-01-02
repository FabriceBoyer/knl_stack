import { ExternalLink, Server } from 'lucide-react'
import { ACTIONS } from '../state/actions'
import { useStore } from '../state/store'
import { useLang, useT } from './hooks'

const SOURCE = 'https://github.com/FabriceBoyer/knl_stack'

function Example({ lines }: { lines: [string, string][] }) {
  return (
    <ol className="doc-stack" reversed>
      {lines.map(([kind, text]) => <li key={text} data-kind={kind}>{text}</li>)}
    </ol>
  )
}

const French = () => (
  <>
    <h3>Créer un lien</h3>
    <p>La pile se lit <strong>de bas en haut</strong> : d’abord les éléments, puis l’opération qui les utilise.</p>
    <Example lines={[['op', 'Ajouter un lien'], ['entity', 'ACME (objet)'], ['property', 'employeur (propriété)'], ['entity', 'Alice (sujet)']]} />
    <p>Cherche chaque élément, déplie-le et empile-le, puis touche « Lier ». Si l’élément n’existe pas, « Créer et empiler » le prépare. Rien n’est écrit avant « Appliquer », et tout est écrit d’un coup ou pas du tout.</p>
    <h3>Enchaîner</h3>
    <p>Une pile peut contenir plusieurs phrases. Une justification s’ajoute juste après son lien : empile la source, puis « Justifier ». Pour un lien déjà enregistré, déplie-le dans la sélection et touche l’icône de lien pour l’empiler entier.</p>
    <Example lines={[['op', 'Ajouter une justification'], ['entity', 'E-mail du 12 mars'], ['op', 'Ajouter un lien'], ['entity', 'ACME'], ['property', 'employeur'], ['entity', 'Alice']]} />
    <h3>Partir d’un modèle</h3>
    <p>Un modèle prépare une pile dont il reste à compléter quelques champs : rendez-vous, note de journal, dette, emprunt, idée, activité… Un champ facultatif laissé vide est simplement ignoré. Le modèle s’ajoute seulement à la pile : c’est toi qui l’appliques ensuite. « Enregistrer la pile comme modèle » garde ta propre pile, en choisissant ce qui sera demandé à chaque fois.</p>
    <h3>Partir d’un texte</h3>
    <p>La vue « Texte » transforme un message, une note ou un article en pile. Colle-le, touche un mot, étends le choix au mot voisin si besoin, puis choisis l’entité ou la relation trouvée, ou crée-la. Les noms connus, dates, heures et montants sont soulignés : un seul appui les prend en entier. Chaque choix remplit le lien en bas, sujet, propriété, objet ; « Empiler le lien » l’ajoute à la pile et garde le sujet pour le suivant.</p>
    <h3>Chercher une adresse, une entreprise, un livre, un produit</h3>
    <p>Dans la recherche, choisis une autre source : OpenStreetMap, l’Annuaire des Entreprises, Open Library ou Open Food Facts, puis lance la recherche. Un SIREN, un ISBN ou un code-barres marche aussi, et « Scanner un code-barres » lit celui d’un livre ou d’un produit avec l’appareil photo. Les formulaires et la vue « Texte » proposent ces sources sous « Chercher ailleurs ». Le résultat n’entre dans ton graphe que si tu l’empiles et appliques ; sa sélection ouvre ensuite sa page d’origine et, pour un lieu ou une entreprise, la navigation du téléphone. Un lieu affiche aussi ses horaires et son contact, relus dans OpenStreetMap à chaque fois ; pour un lieu de Wikidata, touche « Horaires et contact ».</p>
    <h3>Chercher par proximité</h3>
    <p>Dans la recherche, « Par proximité » trouve des entités sans connaître leur nom, à partir de celles que tu donnes. Les plus liées à toutes viennent en premier, avec la raison : un lien direct, ou un détour par une autre entité. « Chercher autour », sur une ligne dépliée, ajoute une entité de départ.</p>
    <h3>Importer un document</h3>
    <p>« Importer un document » lit une facture, une ordonnance ou une autre pièce, en PDF ou en photo. Fais-la lire par l’appli Claude, sans clé : copie la demande préparée, colle-la dans une conversation, puis rapporte la réponse. Tu obtiens une fiche et ce qui en découle : paiement, rendez-vous, traitement. Décoche ce qui est inutile, corrige les champs, puis applique la pile. Le fichier d’origine va dans ton ownCloud, et le document justifie chaque lien. Saisis d’abord ton accès à ownCloud dans les Réglages, rubrique « Import de documents » : il reste sur cet appareil. Avec une clé API Claude, facultative et payante, la lecture se fait sans copier-coller.</p>
    <h3>Réutiliser une pile</h3>
    <p>L’historique garde les dernières piles appliquées. « Réempiler » en remet une dans la pile, sans l’appliquer : tu peux la modifier avant.</p>
    <h3>Nœuds spéciaux</h3>
    <p>« Moi », une date, un montant ou ta position s’empilent depuis les actions. Le même jour donne toujours le même nœud : sélectionne-le pour retrouver tout ce qui s’y rattache.</p>
    <h3>Vues : calendrier, journal, personnes, table</h3>
    <p>Le panneau « Vues » montre ton graphe sous un angle choisi en haut. Le calendrier montre tes rendez-vous par mois, semaine, jour ou en planning. Touche une heure libre pour y préparer un rendez-vous, ou un rendez-vous pour l’ouvrir. Le journal rassemble tout ce qui est lié à chaque jour, le plus récent en haut : notes, rendez-vous, dépenses, échéances… Une nouvelle note ou un nouveau rendez-vous apparaît une fois la pile appliquée.</p>
    <p>La vue « Personnes » rassemble ce qui est connu de quelqu’un : idées, activités, rendez-vous, dettes… Elle s’ouvre sur toi ; « Changer » mène aux autres. Touche le titre d’un bloc pour le replier. Ta page montre aussi tout ce qui n’est attribué à personne.</p>
    <p>La vue « Table » liste tout ce que tu as ajouté, un triplet par ligne. Filtre par texte ou par propriété, trie en touchant un titre de colonne, et touche une cellule pour l’ouvrir, filtrer sur elle ou l’empiler.</p>
    <h3>Rappels</h3>
    <p>Ajoute un ou plusieurs rappels en créant un rendez-vous, ou plus tard depuis sa sélection. Ils s’affichent tant que l’application est ouverte, même en arrière-plan. Pour être prévenu application fermée, « Vers l’agenda » copie le rendez-vous et ses rappels dans l’agenda du téléphone.</p>
    <h3>Auto-description</h3>
    <p>La description de tes objets commence par tes mots et continue avec leurs liens sortants. Décoche « Auto-description » dans « Modifier » pour ne garder que ton texte.</p>
    <h3>Se déplacer</h3>
    <ul>
      <li>Glisse à gauche ou à droite, ou utilise les flèches du bas, pour changer de panneau.</li>
      <li>Un premier appui sur un nœud montre ses détails, un second le sélectionne.</li>
      <li>Touche un élément de la pile pour voir ses détails et le dupliquer.</li>
      <li>Appui long sur un élément de la pile, puis glisse, pour le déplacer.</li>
      <li>Au clavier : <kbd>Ctrl K</kbd> pour les actions, <kbd>↑</kbd> <kbd>↓</kbd> dans les listes, <kbd>Entrée</kbd> pour déplier puis sélectionner.</li>
    </ul>
    <h3>Reconnaître les nœuds</h3>
    <ul className="doc-marks">
      <li><span className="mark" /> Élément Wikidata</li>
      <li><span className="mark" data-property /> Propriété Wikidata</li>
      <li><span className="mark" data-personal /> Nœud personnel</li>
      <li><span className="mark" data-property data-personal /> Propriété personnelle</li>
    </ul>
    <p>Les liens Wikidata sont en lecture seule. Tu peux en revanche ajouter tes propres liens sur n’importe quelle entité Wikidata.</p>
    <h3>Toutes les actions</h3>
  </>
)
const English = () => (
  <>
    <h3>Create a link</h3>
    <p>The stack reads <strong>from bottom to top</strong>: items first, then the operation that uses them.</p>
    <Example lines={[['op', 'Add link'], ['entity', 'ACME (object)'], ['property', 'employer (property)'], ['entity', 'Alice (subject)']]} />
    <p>Search for each item, unfold it and add it to the stack, then tap “Link”. If an item does not exist, “Create and add to stack” prepares it. Nothing is written before “Apply”, and everything is written at once or not at all.</p>
    <h3>Chain operations</h3>
    <p>A stack can hold several sentences. A justification goes right after its link: add the source, then “Justify”. For a link that is already saved, unfold it in the selection and tap the link icon to add it whole.</p>
    <Example lines={[['op', 'Add justification'], ['entity', 'Email of March 12'], ['op', 'Add link'], ['entity', 'ACME'], ['property', 'employer'], ['entity', 'Alice']]} />
    <h3>Start from a template</h3>
    <p>A template prepares a stack with a few fields left to fill in: appointment, journal entry, debt, borrowing, idea, activity… An optional field left empty is simply skipped. The template is only added to the stack: you apply it yourself afterwards. “Save stack as template” keeps your own stack, and lets you choose what is asked each time.</p>
    <h3>Start from a text</h3>
    <p>The “Text” view turns a message, a note or an article into a stack. Paste it, tap a word, extend the choice to the next word if needed, then pick the entity or relation found, or create it. Known names, dates, times and amounts are underlined: one tap takes them whole. Each choice fills the link at the bottom, subject, property, object; “Add link to stack” adds it and keeps the subject for the next one.</p>
    <h3>Find an address, a company, a book, a product</h3>
    <p>In the search, choose another source: OpenStreetMap, the French company directory, Open Library or Open Food Facts, then start the search. A SIREN number, an ISBN or a barcode works too, and “Scan a barcode” reads the one of a book or a product with the camera. Forms and the “Text” view offer these sources under “Search elsewhere”. The result enters your graph only once you stack and apply it; its selection then opens its original page and, for a place or a company, the phone’s navigation. A place also shows its opening hours and contact, read again from OpenStreetMap each time; for a place of Wikidata, tap “Opening hours and contact”.</p>
    <h3>Search by proximity</h3>
    <p>In the search, “By proximity” finds entities without knowing their name, from the ones you give. Those linked to the most of them come first, with the reason: a direct link, or a detour through another entity. “Search around”, on an unfolded row, adds a starting entity.</p>
    <h3>Import a document</h3>
    <p>“Import a document” reads an invoice, a prescription or another paper, as a PDF or a photo. Have the Claude app read it, without a key: copy the prepared request, paste it into a conversation, then bring the answer back. You get an entry for it and for what comes from it: payment, appointment, treatment. Untick what you do not need, correct the fields, then apply the stack. The original file goes to your ownCloud, and the document justifies every link. First enter your ownCloud access in the settings, under “Document import”: it stays on this device. With a Claude API key, optional and paid, reading needs no copy and paste.</p>
    <h3>Use a stack again</h3>
    <p>The history keeps the latest applied stacks. “Restack” puts one back in the stack without applying it, so you can change it first.</p>
    <h3>Special nodes</h3>
    <p>“Me”, a date, an amount or your position can be added to the stack from the actions. The same day always gives the same node: select it to find everything attached to it.</p>
    <h3>Views: calendar, journal, people, table</h3>
    <p>The “Views” panel shows your graph from an angle chosen at the top. The calendar shows your appointments by month, week, day or as a schedule. Tap a free time to prepare an appointment there, or an appointment to open it. The journal gathers everything linked to each day, latest first: entries, appointments, expenses, due dates… A new entry or appointment appears once the stack is applied.</p>
    <p>The “People” view gathers what is known about someone: ideas, activities, appointments, debts… It opens on you; “Change” leads to the others. Tap the title of a block to fold it. Your page also shows everything that is not attributed to anyone.</p>
    <p>The “Table” view lists everything you added, one triple per row. Filter by text or by property, tap a column title to sort, and tap a cell to open it, filter on it or add it to the stack.</p>
    <h3>Reminders</h3>
    <p>Add one or more reminders when you create an appointment, or later from its selection. They show while the application is open, even in the background. To be told when it is closed, “To calendar app” copies the appointment and its reminders to the phone’s calendar.</p>
    <h3>Auto-description</h3>
    <p>The description of your objects starts with your words and goes on with their outgoing links. Untick “Auto-description” in “Edit” to keep your text only.</p>
    <h3>Move around</h3>
    <ul>
      <li>Swipe left or right, or use the bottom arrows, to change panel.</li>
      <li>Tap a node once for details, tap again to select it.</li>
      <li>Tap a stack item to see its details and duplicate it.</li>
      <li>Long-press a stack item, then drag, to move it.</li>
      <li>On a keyboard: <kbd>Ctrl K</kbd> for actions, <kbd>↑</kbd> <kbd>↓</kbd> in lists, <kbd>Enter</kbd> to unfold then select.</li>
    </ul>
    <h3>Recognise nodes</h3>
    <ul className="doc-marks">
      <li><span className="mark" /> Wikidata item</li>
      <li><span className="mark" data-property /> Wikidata property</li>
      <li><span className="mark" data-personal /> Personal node</li>
      <li><span className="mark" data-property data-personal /> Personal property</li>
    </ul>
    <p>Wikidata links are read-only. You can still add your own links to any Wikidata entity.</p>
    <h3>All actions</h3>
  </>
)

export function DocsPanel() {
  const t = useT()
  return (
    <div className="panel-scroll docs">
      {useLang() === 'fr' ? <French /> : <English />}
      <ul className="doc-actions">
        {ACTIONS.map((a) => (
          <li key={a.id}><span className="action-icon" data-tone={a.category}><a.icon /></span>{t(a.label)}{a.keys && <kbd>{a.keys}</kbd>}</li>
        ))}
      </ul>
      <h3>{t('server.title')}</h3>
      <p>{t('server.why')}</p>
      <button className="button" onClick={() => useStore.setState({ sheet: 'server' })}><Server />{t('action.serverHelp')}</button>
      <h3>{t('docs.source')}</h3>
      <p>{t('docs.sourceHelp')}</p>
      <a className="button" href={SOURCE} target="_blank" rel="noreferrer"><ExternalLink />{t('docs.openSource')}</a>
    </div>
  )
}
