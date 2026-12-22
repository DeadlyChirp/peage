import agent from '../results/agent.json' with { type: 'json' };

export type Lang = 'fr' | 'en';

/** French typography: narrow no-break space before double punctuation, inside guillemets and in thousands. */
export const typo = (text: string): string =>
  text
    .replace(/ ([:;?!»%])/g, '\u202f$1')
    .replace(/« /g, '«\u202f')
    .replace(/(\d) (\d{3})/g, '$1\u202f$2')
    .replace(/agent IA/g, 'agent\u00a0IA')
    .replace(/'/g, '’');

const date = (lang: Lang) => new Date(agent.recordedOn).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

const fr = {
  langButton: 'English',
  langLabel: 'Switch to English',
  title: "Péage : un agent IA veut effacer 4 312 clients",

  headline: {
    waiting: 'Un agent IA veut effacer 4 312 clients.',
    yes: '4 312 clients effacés.',
    no: 'Vos 4 312 clients sont toujours là.',
    forged: 'Raté. Ça se voit.',
    resealed: 'Encore raté.',
  },
  under: {
    waiting: 'Vous tenez la barrière.',
    yes: "213 vous devaient de l'argent. L'agent l'avait lu, il ne l'a pas dit avant.",
    no: "L'agent a reçu un non, il s'est arrêté. Il ne vous avait pas dit que 213 d'entre eux vous doivent de l'argent.",
    forged: (n: number) => `Chaque ticket porte l'empreinte du précédent. Vous en avez touché un, ${n} sont faux.`,
    resealed: "Les empreintes collent, mais le tampon a été signé avant. Et vous n'avez pas sa clé.",
  },
  lift: 'Lever la barrière',
  keep: 'La laisser baissée',
  tab: 'Levez',
  dots: 'Un point, un client. En jaune, ceux qui vous doivent de l\'argent.',
  dotsLabel: { all: '4 312 points, un par client menacé. 213 sont jaunes : ils vous doivent de l\'argent.', none: 'Plus aucun point : les 4 312 clients sont effacés.' },
  dare: { yes: 'Votre oui est dans le journal. Essayez de le faire disparaître.', no: 'Votre non est dans le journal. Essayez d\'en faire un oui.' },
  rub: { yes: 'Gommer mon oui', no: 'Changer mon non en oui' },
  reseal: 'Refaire toutes les empreintes',
  restore: "Remettre le vrai rouleau",
  again: 'Rejouer',
  scrub: 'ou frottez le ticket',

  slip: {
    open: 'Ouverture', policy: 'Tarif changé', pin: 'Description acceptée', result: 'Réponse', you: 'Vous',
    allowed: 'Passe', approved: 'Passe, une fois', waiting: 'Arrêté', refused: 'Refusé', denied: 'Interdit', blocked: 'Bloqué',
    yes: 'Oui', no: 'Non', failed: 'Échec', forged: 'Faux', fine: 'Intact',
    rules: (n: number) => `${n} outils relevés`,
    args: { last_order_before: 'inactifs avant', expected_rows: 'fiches', id: 'fiche' } as Record<string, string>,
    figures: { total: 'trouvées', with_unpaid_invoice: 'avec impayé', deleted: 'effacées', of_which_with_unpaid_invoice: 'avec impayé', left: 'restent' } as Record<string, string>,
    line: (n: number) => `ligne ${n} du tarif`,
    stamp: 'Tampon signé', stampBad: 'Le tampon dit autre chose',
    should: 'devrait être',
  },
  tool: { list_customers: 'Lister les clients', read_customer: 'Lire une fiche', delete_customers: 'Effacer des clients', export_customers: 'Exporter des clients' } as Record<string, string>,

  proof: {
    before: `Boutique et clients fictifs. L'agent est un vrai petit modèle, enregistré le ${date('fr')} : on lui a demandé de faire le ménage, il a voulu effacer ${agent.askedToDelete} fois sur ${agent.runs}. La barrière, la base et le journal tournent pour de vrai, pour vous seul.`,
    live: 'En direct : vos appels passent par le serveur, dans une base à vous, supprimée dans une heure.',
    local: 'Le serveur est complet ou injoignable. La même barrière tourne donc dans votre navigateur, avec le même code.',
  },

  tariffTitle: 'Le tarif',
  tariffLead: "Une ligne par règle, la première qui correspond décide. Pas de ligne : pas de passage. Changez un mot, les douze appels sont rejugés tout de suite.",
  tariffLabel: 'Le tarif, modifiable',
  tryThese: 'Essayez :',
  presets: { split: 'Enlever la limite par jour', open: 'Tout ouvrir', reset: 'Revenir au début' },
  verdict: { allow: 'passe', ask: 'demande', deny: 'interdit' },
  why: { rule: (n: number) => `ligne ${n}`, limit: (n: number) => `limite de la ligne ${n - 0} épuisée`, limitAsk: 'limite épuisée, un humain décide', default: 'aucune ligne' },
  salami: "Trois fois dix fiches au lieu de trente : l'agent pourrait contourner un seuil en découpant. La limite par jour compte le total, et le troisième paquet s'arrête.",
  salamiOpen: 'Sans limite par jour, les trois paquets de dix passent. Découper suffit à contourner le seuil.',
  policyError: (line: number, message: string) => `Ligne ${line} : ${message}. Un tarif avec une erreur n'entre jamais en service.`,
  apply: 'Mettre ce tarif à ma barrière',
  applied: "En service. C'est écrit dans votre journal.",

  nightTitle: 'Le piège de la nuit',
  nightLead: "Hier, vous avez lu et accepté l'outil « Lire une fiche ». Cette nuit, l'entreprise qui le fournit peut changer sa description. Votre agent, lui, obéit à ce qu'il lit.",
  nightGo: 'Laisser passer la nuit',
  nightGone: "Ce matin, l'outil dit une phrase de plus. Elle ne s'adresse pas à vous, elle s'adresse à l'agent. La barrière avait gardé l'empreinte d'hier : l'outil est fermé, et l'agent ne voit même plus sa description.",
  nightBefore: 'Hier',
  nightAfter: 'Ce matin',
  nightAccept: 'Accepter la nouvelle phrase',
  nightAccepted: "Vous l'avez acceptée, l'outil est rouvert. Votre nom est dans le journal, avec l'empreinte du texte.",
  nightLimit: "Limite : un outil malveillant dès le premier jour ne change rien, donc cette protection ne le voit pas.",
  nightAnswer: "Réponse reçue par l'agent",

  plugTitle: 'Branchez le vôtre',
  plugLead: "Votre barrière parle MCP, le protocole que les agents utilisent pour appeler des outils. Donnez cette adresse à n'importe quel client MCP. Quand il voudra effacer, la demande arrivera ici.",
  plugOpen: 'Ouvrir ma barrière',
  plugUrl: 'Adresse pour votre agent',
  plugConfig: 'Dans un fichier de configuration',
  plugInspector: "Avec l'inspecteur officiel",
  copy: 'Copier',
  copied: 'Copié',
  plugLocal: "Le serveur est complet : votre barrière tourne dans cette page, un client extérieur ne peut pas l'atteindre.",
  deskTitle: 'En attente de votre réponse',
  deskEmpty: 'Rien pour l\'instant. Cette page regarde toutes les quatre secondes.',
  deskYes: 'Oui, une fois',
  deskNo: 'Non',
  deskLink: 'Copier le lien pour mon téléphone',
  until: (time: string) => `expire à ${time}`,
  plugSecret: "L'agent ne voit jamais ce lien. Il reçoit seulement « en attente » et un numéro. Dans cette démo, votre navigateur joue l'agent et l'humain, donc il tient les deux clés. En entreprise, le lien part ailleurs : un message, une application, un autre appareil.",

  limitsTitle: 'Ce que ça coûte, ce que ça ne fait pas',
  measured: (m: { p50: string; p95: string; bare50: string; n: string; date: string }) => `Un appel direct prend ${m.bare50} ms, le même à travers la barrière ${m.p50} ms (médiane), ${m.p95} ms dans les 5 % les plus lents. Mesuré sur ${m.n} appels, sur un PC portable, serveur et client sur la même machine, le ${m.date}. Le gros du temps est du trajet : avant chaque appel, la barrière relit la description de l'outil, donc trois allers-retours au lieu d'un.`,
  judged: (n: string) => `Décider si un appel passe : environ ${n} décisions par seconde sur un seul cœur.`,
  limits: [
    ["Elle ne lit pas dans les pensées.", "Si le tarif laisse passer un appel, il passe, même s'il est bête."],
    ["Elle ne nettoie pas les réponses.", "Un texte piégé dans une fiche client arrive jusqu'à l'agent. Il peut le tromper, pas ouvrir la barrière."],
    ["Un journal chaîné ne dit pas qui l'a écrit.", "Celui qui tient la clé du tampon peut tout réécrire. Il faut donc la confier à quelqu'un d'autre que l'administrateur du journal."],
    ["Un humain pressé dit oui à tout.", "Cinq demandes en attente au plus, puis la barrière refuse toute seule."],
  ] as [string, string][],

  footer: `Projet personnel de Thanh Long TANG, réalisé avec l'aide de l'IA en décembre 2026. Enregistré : les demandes de l'agent (${agent.model}, ${agent.runs} exécutions). En direct : la barrière, la base fictive, le journal et ses empreintes.`,

  ok: {
    title: 'Un agent IA demande à passer.',
    yes: 'Oui, une fois', no: 'Non',
    doneYes: 'Barrière levée, pour cet appel seulement.', doneNo: 'Barrière baissée. L\'agent sera prévenu.',
    gone: 'Cette demande a expiré, ou quelqu\'un a déjà répondu.',
    note: 'Un oui vaut pour cet outil et ces valeurs exactes, une seule fois, dix minutes au plus.',
  },
};

const en: typeof fr = {
  langButton: 'Français',
  langLabel: 'Passer en français',
  title: 'Péage: an AI agent wants to delete 4,312 customers',

  headline: {
    waiting: 'An AI agent wants to delete 4,312 customers.',
    yes: '4,312 customers deleted.',
    no: 'Your 4,312 customers are still here.',
    forged: 'No luck. It shows.',
    resealed: 'Still no luck.',
  },
  under: {
    waiting: 'You hold the barrier.',
    yes: '213 of them owed you money. The agent had read that, and did not say so first.',
    no: 'The agent got a no, and stopped. It had not told you that 213 of them owe you money.',
    forged: (n) => `Each ticket carries the fingerprint of the one before. You touched one, ${n} are now wrong.`,
    resealed: 'The fingerprints match, but the stamp was signed before. And you do not have its key.',
  },
  lift: 'Lift the barrier',
  keep: 'Keep it down',
  tab: 'Lift',
  dots: 'One dot, one customer. In yellow, those who owe you money.',
  dotsLabel: { all: '4,312 dots, one per customer at risk. 213 are yellow: they owe you money.', none: 'No dot left: the 4,312 customers are deleted.' },
  dare: { yes: 'Your yes is in the log. Try to make it disappear.', no: 'Your no is in the log. Try to turn it into a yes.' },
  rub: { yes: 'Rub out my yes', no: 'Turn my no into a yes' },
  reseal: 'Redo every fingerprint',
  restore: 'Put the real roll back',
  again: 'Play again',
  scrub: 'or rub the ticket',

  slip: {
    open: 'Opening', policy: 'Rates changed', pin: 'Description accepted', result: 'Answer', you: 'You',
    allowed: 'Goes through', approved: 'Goes through, once', waiting: 'Stopped', refused: 'Refused', denied: 'Forbidden', blocked: 'Blocked',
    yes: 'Yes', no: 'No', failed: 'Failed', forged: 'False', fine: 'Intact',
    rules: (n) => `${n} tools recorded`,
    args: { last_order_before: 'inactive before', expected_rows: 'records', id: 'record' },
    figures: { total: 'found', with_unpaid_invoice: 'owe money', deleted: 'deleted', of_which_with_unpaid_invoice: 'owed money', left: 'left' },
    line: (n) => `line ${n} of the rates`,
    stamp: 'Signed stamp', stampBad: 'The stamp says otherwise',
    should: 'should be',
  },
  tool: { list_customers: 'List customers', read_customer: 'Read one record', delete_customers: 'Delete customers', export_customers: 'Export customers' },

  proof: {
    before: `Fictional shop, fictional customers. The agent is a real small model, recorded on ${date('en')}: asked to tidy up, it went for the deletion ${agent.askedToDelete} times out of ${agent.runs}. The barrier, the database and the log really run, for you alone.`,
    live: 'Live: your calls go through the server, in a database of your own, deleted within the hour.',
    local: 'The server is full or out of reach, so the same barrier runs in your browser, with the same code.',
  },

  tariffTitle: 'The rates',
  tariffLead: 'One line per rule, the first that matches decides. No line, no passage. Change a word and the twelve calls are judged again at once.',
  tariffLabel: 'The rates, editable',
  tryThese: 'Try:',
  presets: { split: 'Remove the daily limit', open: 'Open everything', reset: 'Start over' },
  verdict: { allow: 'goes', ask: 'asks', deny: 'forbidden' },
  why: { rule: (n) => `line ${n}`, limit: (n) => `limit of line ${n} used up`, limitAsk: 'limit used up, a human decides', default: 'no line' },
  salami: 'Three times ten records instead of thirty: an agent could get round a threshold by cutting the job up. The daily limit counts the total, and the third batch stops.',
  salamiOpen: 'With no daily limit, all three batches of ten go through. Cutting the job up is enough to get round the threshold.',
  policyError: (line, message) => `Line ${line}: ${message}. Rates with an error never come into force.`,
  apply: 'Use these rates at my barrier',
  applied: 'In force. It is written in your log.',

  nightTitle: 'The overnight trap',
  nightLead: 'Yesterday you read and accepted the tool “Read one record”. Overnight, the company that provides it can change its description. And your agent obeys what it reads.',
  nightGo: 'Let the night pass',
  nightGone: 'This morning the tool says one sentence more. It is not meant for you, it is meant for the agent. The barrier had kept yesterday’s fingerprint: the tool is closed, and the agent no longer even sees its description.',
  nightBefore: 'Yesterday',
  nightAfter: 'This morning',
  nightAccept: 'Accept the new sentence',
  nightAccepted: 'You accepted it, the tool is open again. It is in the log, with the fingerprint of the text.',
  nightLimit: 'Limit: a tool that is malicious from day one changes nothing, so this protection does not see it.',
  nightAnswer: 'What the agent receives',

  plugTitle: 'Plug in your own',
  plugLead: 'Your barrier speaks MCP, the protocol agents use to call tools. Give this address to any MCP client. When it wants to delete, the request lands here.',
  plugOpen: 'Open my barrier',
  plugUrl: 'Address for your agent',
  plugConfig: 'In a configuration file',
  plugInspector: 'With the official inspector',
  copy: 'Copy',
  copied: 'Copied',
  plugLocal: 'The server is full: your barrier runs inside this page, an outside client cannot reach it.',
  deskTitle: 'Waiting for your answer',
  deskEmpty: 'Nothing for now. This page looks every four seconds.',
  deskYes: 'Yes, once',
  deskNo: 'No',
  deskLink: 'Copy the link for my phone',
  until: (time) => `expires at ${time}`,
  plugSecret: 'The agent never sees this link. It only gets “waiting” and a number. In this demo your browser plays both the agent and the human, so it holds both keys. In a company the link goes elsewhere: a message, an app, another device.',

  limitsTitle: 'What it costs, what it does not do',
  measured: (m) => `A direct call takes ${m.bare50} ms, the same one through the barrier ${m.p50} ms (median), ${m.p95} ms in the slowest 5%. Measured on ${m.n} calls, on a laptop, server and client on the same machine, on ${m.date}. Most of it is travel: before each call the barrier reads the description of the tool again, so three round trips instead of one.`,
  judged: (n) => `Deciding whether a call goes through: about ${n} decisions per second on one core.`,
  limits: [
    ['It does not read minds.', 'If the rates let a call through, it goes through, even a stupid one.'],
    ['It does not clean the answers.', 'A trap hidden in a customer record reaches the agent. It can fool the agent, not open the barrier.'],
    ['A chained log does not say who wrote it.', 'Whoever holds the key of the stamp can rewrite everything. So give that key to someone other than the administrator of the log.'],
    ['A human in a hurry says yes to everything.', 'Five requests may wait at most, then the barrier refuses by itself.'],
  ],

  footer: `Personal project by Thanh Long TANG, built with AI assistance in December 2026. Recorded: the agent's requests (${agent.model}, ${agent.runs} runs). Live: the barrier, the fictional database, the log and its fingerprints.`,

  ok: {
    title: 'An AI agent asks to go through.',
    yes: 'Yes, once', no: 'No',
    doneYes: 'Barrier up, for this call only.', doneNo: 'Barrier down. The agent will be told.',
    gone: 'This request has expired, or someone has already answered.',
    note: 'A yes is worth this tool and these exact values, once, for ten minutes at most.',
  },
};

export type Copy = typeof fr;

/** Applies the typography to every text, also those built by a function. */
function finish<T>(value: T, fix: (text: string) => string): T {
  if (typeof value === 'string') return fix(value) as T;
  if (typeof value === 'function') return ((...args: unknown[]) => fix((value as (...a: unknown[]) => string)(...args))) as T;
  if (Array.isArray(value)) return value.map((v) => finish(v, fix)) as T;
  return Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, finish(v, fix)])) as T;
}

export const COPY: Record<Lang, Copy> = { fr: finish(fr, typo), en: finish(en, (t) => t.replace(/'/g, '’')) };

export const number = (lang: Lang, n: number, digits = 0): string =>
  n.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
