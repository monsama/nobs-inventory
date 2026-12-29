/* The words of an entry sheet in each language it can be printed in, for the page (08-sheets.js) and the PDF
   (server/sheet-pdf.js) alike. The language is chosen when the sheet is made and kept with it, so a sheet printed again
   reads as the first time. No DOM here. A sheet without a password is a device handout and is titled so. */
import { TYPE_LABELS } from './type-labels.js';
export const SHEET_LANGS = { en: 'English', de: 'Deutsch', fr: 'Français', it: 'Italiano' };
export const sheetLang = v => Object.hasOwn(SHEET_LANGS, String(v)) ? String(v) : 'en';

const T = {
  en: {
    title: 'Entry sheet', handout: 'Device handout', issued: d => `Issued ${d}`, by: b => `by ${b}`,
    person: 'Person', name: 'Name', dept: 'Department', profile: { title: 'Title', office: 'Office', manager: 'Manager', mail: 'E-mail' }, login: 'Windows sign-in name',
    signin: 'Sign-in', pwLabel: 'Initial password of your Windows account',
    pwNote: 'Windows may ask you to choose your own password when you first sign in. Keep this sheet private and do not write your new password on it.',
    once: 'The initial password was printed on the first copy of this sheet only and is not kept. IT can set a new one.',
    asBefore: ['Sign in with your Windows account', 'as before.'],
    gone: days => `The initial password is no longer on this copy of the sheet. It has been changed, or ${days} days have passed. IT can set a new one.`,
    devices: 'Devices handed out', cols: ['Inventory no.', 'Type', 'Name', 'Model', 'Serial number'], none: 'No devices are handed out with this sheet.', note: 'Note',
    confirm: 'I have received the devices listed above in working order. I will look after them and give them back when I leave or when IT asks.',
    signPerson: n => `Date, signature of ${n}`, signIt: 'Date, signature of IT', virtual: 'virtual',
    types: {},
  },
  de: {
    title: 'Eintrittsblatt', handout: 'Geräteausgabe', issued: d => `Ausgestellt am ${d}`, by: b => `von ${b}`,
    person: 'Person', name: 'Name', dept: 'Abteilung', profile: { title: 'Funktion', office: 'Büro', manager: 'Vorgesetzte Person', mail: 'E-Mail' }, login: 'Windows-Anmeldename',
    signin: 'Anmeldung', pwLabel: 'Erstes Passwort Ihres Windows-Kontos',
    pwNote: 'Windows fordert Sie bei der ersten Anmeldung möglicherweise auf, ein eigenes Passwort zu wählen. Bewahren Sie dieses Blatt vertraulich auf und notieren Sie Ihr neues Passwort nicht darauf.',
    once: 'Das erste Passwort stand nur auf dem ersten Ausdruck dieses Blattes und wird nicht aufbewahrt. Die IT kann ein neues setzen.',
    asBefore: ['Melden Sie sich wie bisher mit Ihrem Windows-Konto', 'an.'],
    gone: days => `Das erste Passwort steht nicht mehr auf diesem Blatt. Es wurde geändert, oder ${days} Tage sind vergangen. Die IT kann ein neues setzen.`,
    devices: 'Ausgegebene Geräte', cols: ['Inventar-Nr.', 'Typ', 'Name', 'Modell', 'Seriennummer'], none: 'Mit diesem Blatt werden keine Geräte ausgegeben.', note: 'Bemerkung',
    confirm: 'Ich habe die oben aufgeführten Geräte in einwandfreiem Zustand erhalten. Ich gehe sorgfältig damit um und gebe sie zurück, wenn ich austrete oder die IT darum bittet.',
    signPerson: n => `Datum, Unterschrift ${n}`, signIt: 'Datum, Unterschrift IT', virtual: 'virtuell',
    types: { camera: 'Kamera / Rekorder', vm: 'Server (virtuell)', sip: 'VoIP-Telefon', pbx: 'Telefonanlage', printer: 'Drucker', storage: 'Speicher',
      android: 'Android-Gerät', ios: 'iOS-Gerät', mobile: 'Anderes Mobilgerät', plc: 'SPS / Steuerung', timeclock: 'Zeiterfassung', other: 'Anderes' },
  },
  fr: {
    title: 'Fiche d\'entrée', handout: 'Remise de matériel', issued: d => `Établie le ${d}`, by: b => `par ${b}`,
    person: 'Personne', name: 'Nom', dept: 'Département', profile: { title: 'Fonction', office: 'Bureau', manager: 'Responsable', mail: 'E-mail' }, login: 'Nom d\'utilisateur Windows',
    signin: 'Connexion', pwLabel: 'Mot de passe initial de votre compte Windows',
    pwNote: 'Windows peut vous demander de choisir votre propre mot de passe lors de la première connexion. Gardez cette fiche confidentielle et n\'y notez pas votre nouveau mot de passe.',
    once: 'Le mot de passe initial figurait uniquement sur le premier exemplaire de cette fiche et n\'est pas conservé. L\'IT peut en définir un nouveau.',
    asBefore: ['Connectez-vous comme d\'habitude avec votre compte Windows', '.'],
    gone: days => `Le mot de passe initial ne figure plus sur cet exemplaire. Il a été changé, ou ${days} jours se sont écoulés. L'IT peut en définir un nouveau.`,
    devices: 'Appareils remis', cols: ['N° d\'inventaire', 'Type', 'Nom', 'Modèle', 'Numéro de série'], none: 'Aucun appareil n\'est remis avec cette fiche.', note: 'Remarque',
    confirm: 'J\'ai reçu les appareils ci-dessus en bon état de fonctionnement. J\'en prendrai soin et les rendrai à mon départ ou à la demande de l\'IT.',
    signPerson: n => `Date, signature de ${n}`, signIt: 'Date, signature de l\'IT', virtual: 'virtuel',
    types: { notebook: 'Ordinateur portable', camera: 'Caméra / Enregistreur', server: 'Serveur', vm: 'Serveur (virtuel)', accesspoint: 'Point d\'accès', sip: 'Téléphone VoIP',
      pbx: 'Central téléphonique', monitor: 'Écran', printer: 'Imprimante', patch: 'Panneau de brassage', router: 'Routeur', firewall: 'Pare-feu', storage: 'Stockage',
      android: 'Appareil Android', ios: 'Appareil iOS', mobile: 'Autre appareil mobile', plc: 'Automate / Contrôleur', timeclock: 'Pointeuse', rack: 'Baie', other: 'Autre' },
  },
  it: {
    title: 'Scheda di entrata', handout: 'Consegna dispositivi', issued: d => `Emessa il ${d}`, by: b => `da ${b}`,
    person: 'Persona', name: 'Nome', dept: 'Reparto', profile: { title: 'Funzione', office: 'Ufficio', manager: 'Responsabile', mail: 'E-mail' }, login: 'Nome utente Windows',
    signin: 'Accesso', pwLabel: 'Password iniziale del suo account Windows',
    pwNote: 'Al primo accesso Windows potrebbe chiederle di scegliere una password propria. Conservi questa scheda in modo riservato e non vi annoti la nuova password.',
    once: 'La password iniziale era stampata solo sulla prima copia di questa scheda e non viene conservata. L\'IT può impostarne una nuova.',
    asBefore: ['Acceda come finora con il suo account Windows', '.'],
    gone: days => `La password iniziale non è più su questa copia della scheda. È stata cambiata, oppure sono trascorsi ${days} giorni. L'IT può impostarne una nuova.`,
    devices: 'Dispositivi consegnati', cols: ['N. inventario', 'Tipo', 'Nome', 'Modello', 'Numero di serie'], none: 'Con questa scheda non vengono consegnati dispositivi.', note: 'Nota',
    confirm: 'Ho ricevuto i dispositivi sopra elencati in buono stato. Ne avrò cura e li restituirò quando lascerò l\'azienda o su richiesta dell\'IT.',
    signPerson: n => `Data, firma di ${n}`, signIt: 'Data, firma dell\'IT', virtual: 'virtuale',
    types: { notebook: 'Portatile', camera: 'Telecamera / Registratore', vm: 'Server (virtuale)', accesspoint: 'Access point', sip: 'Telefono VoIP', pbx: 'Centralino',
      printer: 'Stampante', patch: 'Patch panel', firewall: 'Firewall', storage: 'Storage', android: 'Dispositivo Android', ios: 'Dispositivo iOS',
      mobile: 'Altro dispositivo mobile', plc: 'PLC / Controllore', timeclock: 'Rilevatore presenze', other: 'Altro' },
  },
};
/* The words of a sheet's language; English for a sheet made before languages, or an unknown one. */
export const sheetTexts = lang => T[sheetLang(lang)];
/* A device's type in the sheet's language: a type renamed in Settings keeps its own name, a built-in one is translated,
   a virtual machine says so (as typeLabelOf does in English). */
export function sheetTypeOf(d, types, lang) {
  const t = sheetTexts(lang), key = d && d.type;
  const base = (types && types[key] && types[key].label) || t.types[key] || TYPE_LABELS[key] || key || '';
  return d && d.kind === 'vm' && (key === 'server' || key === 'pc') ? `${base} (${t.virtual})` : base;
}
