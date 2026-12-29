/* Type rules: how a device from Lansweeper gets its type. Shared by the server (which applies them) and the page (which
   shows and edits them). No browser code here.

   A rule looks at one thing Lansweeper reports and names a type: "if the model contains SINAMICS, it is a PLC". The rules
   are tried in order; the first that matches decides. The list ships with these rules and can be changed in
   Settings → Feed; the names in the table of Lansweeper type names come first, and Windows' own word (workstation,
   server, domain controller) last. */
export const RULE_FIELDS = { any: 'Type, model or name', model: 'Model', type: 'Lansweeper type', name: 'Name', chassis: 'Chassis' };

const r = (field, words, to) => ({ field, words, to, on: true });
/* The model names of server lines (HPE, Dell, Fujitsu, Lenovo, IBM, Cisco, Supermicro). */
export const SERVER_MODELS = 'proliant, poweredge, primergy, thinksystem, system x, bladecenter, ucsc-, ucsb-, superserver';
/* Whether a model is one of a server line: it makes a server of a device typed PC, notebook or other, also with a list
   of rules edited in Settings (which may not have the rule above). */
/* A hypervisor by its operating system, model or name: VMware ESXi, Hyper-V Server, HPE SimpliVity, Nutanix, Proxmox,
   XenServer. Not SimpliVity's own virtual controller (OmniStack VC), which is a virtual machine on the node. */
export const isHypervisor = o => { const t = [o && o.os, o && o.model, o && o.feed && o.feed.assetType].map(x => String(x || '')).join(' ');
  return /\besxi\b|vmware esx|vsphere hypervisor|hyper-v server|simplivity|nutanix|proxmox|xenserver|xcp-ng/i.test(t) && !/virtual controller|omnistack ?vc|\bovc\b|virtual platform|virtual machine|\bahv\b/i.test(t + ' ' + (o && o.name || '')); };
export const isServerModel = model => { const m = String(model || '').toLowerCase(); return !!m && SERVER_MODELS.split(',').map(w => w.trim()).some(w => m.includes(w)); };
export const DEFAULT_TYPE_RULES = [
  /* What the model or name says beats Lansweeper's type: it files industrial and video devices it reaches over the
     network as switches, network devices or web servers. */
  r('any', 'simatic, s7-300, s7-400, s7-1200, s7-1500, logo!, modicon, controllogix, compactlogix, guardlogix, micrologix, melsec, plc, programmable controller, saia, pcd, hms industrial, anybus, ewon, wago', 'plc'),
  /* Time clocks (time and attendance terminals) by their maker's line in the model, or a type that says so. Their
     makers' names alone also name servers (INTERFLEX-APP, SRV-DATAFOX): those are in the model only. */
  r('model', 'dormakaba terminal, kaba b-web, b-web 9, b-net 9, interflex if-, intus 5, intus 7, pcs intus, timemoto, zkteco, datafox evo, datafox ix, gantner gt', 'timeclock'),
  r('type', 'zeiterfassung, time clock, timeclock, time recorder, time and attendance', 'timeclock'),
  r('any', 'sinamics, sinumerik, simotion, motion control, powerflex, kinetix, altivar, lexium, movidrive, frequency converter, frequency inverter, servo drive', 'plc'),
  r('any', 'hikvision, ds-2cd, ds-2de, ds-2df, ds-2cv, ds-76, ds-77, ds-86, ds-96, ip camera, network camera, network video recorder, nvr, dvr, axis communications, dahua, cctv', 'camera'),
  /* HPE SimpliVity's OmniStack Virtual Controller: a VM on each node, though Lansweeper may call it a remote access controller.
     Not the word SimpliVity: the nodes themselves are physical servers. */
  r('any', 'omnistack', 'vm'),
  /* A KVM switch (keyboard, video and mouse for several servers) is not a KVM virtual machine. */
  r('any', 'kvm switch, kvm over ip, kvm-over-ip, ip kvm, kvm console, raritan, dominion kx, avocent, aten kvm, aten cn, aten kn, lantronix spider', 'other'),
  /* The names an iLO or iDRAC is given (srv01-ilo) count; the short words that are also common names (bmc, imm, ipmi)
     only count in the model or Lansweeper's type, so a server called bmc-app01 stays a server. */
  r('any', 'integrated lights-out, ilo, idrac, irmc, remote access controller, xclarity controller, integrated management module', 'bmc'),
  r('model', 'bmc, baseboard management controller, ipmi, imm, imm2', 'bmc'),
  r('type', 'bmc, ipmi, imm, out-of-band, out of band management', 'bmc'),
  r('any', 'homeserver, facilityserver, feller, knx, gira, loxone, novar, hmi, operator panel, touch panel', 'plc'),
  /* Fortinet makes switches and access points too: those first, then FortiGate and the other firewalls by name or model. */
  r('any', 'fortiswitch', 'switch'),
  r('any', 'fortiap', 'accesspoint'),
  /* HPE Aruba Instant On switches by their series or name; the rest of the line (further down) are access points. */
  r('any', 'instant on switch, instant on 1830, instant on 1930, instant on 1960, instant on 1430, instant on 1330', 'switch'),
  r('any', 'fortigate, fortiwifi, fortios, fgt-, fgt_, palo alto, sonicwall, watchguard, firebox, sophos xg, sophos utm, sophos firewall, opnsense, pfsense, check point, meraki mx, usg flex, zywall', 'firewall'),
  /* An iPhone or iPad by its name (jdoe-iphone), whatever Lansweeper calls it. */
  r('any', 'iphone, ipad, ipod', 'ios'),
  /* Avaya's network devices are mostly its IP desk phones. */
  r('any', 'avaya', 'sip'),
  r('any', 'omnipcx, oxo connect, oxo0, smartnode, patton electronics, mx-one, telefonbau, tas telefon', 'pbx'),
  r('any', 'gs105, gs108, gs110, gs116, gs305, gs308, gs316, gs324, gs724, gs728, gs752, procurve, catalyst, scalance x, unifi switch, usw-, aruba cx, 8320-, 8325-, 8360-, 6100-, 6200f, 6300f, 6300m, 6400-, 2530-, 2540-, 2930f, 2930m, 5406r, 5412r, aruba networks 6000, aruba networks 6100, aruba networks 6200, aruba networks 6300, aruba networks 6400, aruba networks 2530, aruba networks 2540, aruba networks 2930, aruba networks 83, aruba 6000, aruba 6100, aruba 6200, aruba 6300, aruba 6400, aruba 2530, aruba 2540, aruba 2930, aruba cx, 4sfp, 2sfp, 8sfp', 'switch'),
  /* The model a hypervisor reports for its virtual machines. */
  r('model', 'vmware virtual platform, vmware7,1, vmware20,1, virtual machine, virtualbox, kvm, qemu, hvm domu, standard pc (q35, standard pc (i440fx, ahv', 'vm'),
  r('type', 'vmware guest, virtual machine', 'vm'),
  /* A hypervisor host is a physical server: ESXi, Hyper-V Server, Proxmox and the like, by name, model or type. Its
     virtual machines were taken by the rules just above. */
  r('any', 'esxi, vmware esx, vsphere, vcenter, hyper-v server, proxmox, xenserver, xcp-ng, nutanix, hypervisor, vmware', 'server'),
  /* Server lines by their model: a ProLiant or PowerEdge is a server, whatever Lansweeper's type (Windows) or a name says. */
  r('model', SERVER_MODELS, 'server'),
  /* Printers and multifunction devices by their model line, whatever Lansweeper calls them; after the server rules, so a
     print server stays a server. By name further down, after the computers. */
  r('model', 'laserjet, officejet, pagewide, designjet, imagerunner, imagepress, i-sensys, bizhub, accurio, workcentre, versalink, altalink, phaser, colorqube, ecosys, taskalfa, aficio, mfc-, hl-l, dcp-, ecotank, workforce, color laser, multifunction, mfp', 'printer'),
  r('chassis', 'portable, laptop, notebook, sub notebook, convertible, detachable', 'notebook'),
  /* Naming schemes: NB for a notebook and PC for a desktop, followed by a number (acmenb35, ACMEPC11, ZH-PC-0151). */
  r('name', 'nb, notebook, laptop', 'notebook'),
  r('name', 'pc, desktop, workstation', 'pc'),
  r('model', 'latitude, thinkpad, elitebook, probook, zbook, macbook, surface laptop, surface book, surface pro, ideapad, vivobook, zenbook, travelmate, toughbook, lifebook, notebook, laptop', 'notebook'),
  /* Lansweeper's type names. */
  r('type', 'virtual machine, vm', 'vm'),
  /* A computer Lansweeper scanned as one stays one, whatever its name says (SRV-DRUCKER01, a print server). */
  r('type', 'linux, windows server, server os, windows (server', 'server'),
  r('type', 'laptop, notebook', 'notebook'),
  r('type', 'windows, mac, computer, workstation, pc', 'pc'),
  r('type', 'switch', 'switch'),
  /* A time clock by its name (Zeiterfassung Eingang), after the computers: SRV-ZEITERFASSUNG, a Windows server, stays a
     server. */
  r('name', 'zeiterfassung, time clock, timeclock, stempeluhr', 'timeclock'),
  /* Printers and multifunction devices by their name (MFP-2OG, ZH-PRN-04, Drucker Empfang), and HPE Instant On's access
     points: Lansweeper often files them as web servers or network devices. */
  r('name', 'printer, drucker, mfp, prn, copier, kopierer, plotter, multifunction', 'printer'),
  r('any', 'instant on', 'accesspoint'),
  r('type', 'access point, accesspoint, wireless, wi-fi, wifi, wlan', 'accesspoint'),
  r('type', 'webserver, web', 'other'),
  r('type', 'ipad, iphone, ios', 'ios'),
  r('type', 'android', 'android'),
  r('type', 'tablet, smartphone, mobile', 'mobile'),
  r('type', 'pbx, phone system, pabx, telefonanlage', 'pbx'),
  r('type', 'phone, voip, sip, dect, telefon, gigaset, handset', 'sip'),
  r('type', 'camera, nvr, dvr', 'camera'),
  r('type', 'monitor', 'monitor'),
  r('type', 'printer', 'printer'),
  r('type', 'firewall', 'firewall'),
  r('type', 'modem', 'modem'),
  r('type', 'router', 'router'),
  /* Not before: Lansweeper's "Web server" is no server of ours. */
  r('type', 'server, vmware, virtual', 'server'),
];

/* The words of a rule, lower case. A word of three letters or less matches as a whole word only (pc, vm, ios, nvr), so
   "pc" does not match "pcd" or "spcs"; longer words match anywhere. In a device's name a short word also counts
   when a number or a hyphen follows it, as naming schemes write it: acmenb35, acmepc11, srvvm02, acmenb-x7k2 (Autopilot's
   prefix and random letters). */
const wordsOf = text => String(text || '').toLowerCase().split(',').map(w => w.trim()).filter(Boolean);
const hits = (hay, w) => w.length > 3 ? hay.includes(w) : new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(hay);
const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/* The letters just before it are a site or company prefix (acme, zh) or nothing: one letter alone makes another word
   (ipc2 is an IP camera, not a PC), and so does a prefix ending in i (camipc). */
const hitsInName = (hay, w) => hits(hay, w) || (w.length <= 3 && /^[a-z]+$/.test(w) &&
  [...hay.matchAll(new RegExp(`(?:^|[^a-z])([a-z]*)${esc(w)}(?:\\d+(?=[^a-z0-9]|$)|-)`, 'g'))].some(m => m[1].length !== 1 && !m[1].endsWith('i')));
export function ruleMatches(rule, dev) {
  const text = rule.field === 'any' ? [dev.type, dev.model, dev.name].join(' ') : dev[rule.field];
  const hay = String(text || '').toLowerCase();
  return !!hay && wordsOf(rule.words).some(w => (rule.field === 'name' ? hitsInName : hits)(hay, w));
}
/* The type the rules give a device ({type, model, name, chassis}), and the rule that gave it (null: none matched). */
export function typeByRules(rules, dev) {
  const list = Array.isArray(rules) ? rules : DEFAULT_TYPE_RULES;
  const i = list.findIndex(x => x.on !== false && ruleMatches(x, dev));
  return i < 0 ? { type: 'other', rule: null } : { type: list[i].to, rule: i };
}

/* Returns the first problem with a list of rules, or null. */
export function typeRulesProblem(list, types) {
  if (!Array.isArray(list) || list.length > 300) return 'The type rules are a list of up to 300 rules.';
  for (const [i, x] of list.entries()) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return `Type rule ${i + 1} is not a rule.`;
    if (!RULE_FIELDS[x.field]) return `Type rule ${i + 1} looks at ${x.field}, which is not one of ${Object.keys(RULE_FIELDS).join(', ')}.`;
    if (typeof x.words !== 'string' || !wordsOf(x.words).length || x.words.length > 1000) return `Type rule ${i + 1} needs words to look for (up to 1000 characters).`;
    if (typeof x.to !== 'string' || (types && !types.has(x.to))) return `Type rule ${i + 1} names a type that does not exist: ${x.to}.`;
    if (x.on !== undefined && typeof x.on !== 'boolean') return `Type rule ${i + 1}: on is yes or no.`;
  }
  return null;
}
