/** Eingebaute Zähler, mit denen die Energie-Rechnung arbeitet. */
export type MeterKey =
  | 'bezug'
  | 'einsp'
  | 'pv'
  | 'wrImport'
  | 'wrEinsp'
  | 'wrHaus'
  | 'spLaden'
  | 'spEntladen'
  | 'wp'
  | 'wpWaerme'
  | 'wb'
  | 'km'

export type GroupKey = 'haupt' | 'wr' | 'wp' | 'wb' | 'auto' | 'eigene'

export type IconKey =
  | 'gauge' | 'cpu' | 'sun' | 'zap' | 'export' | 'house' | 'battery' | 'thermo' | 'flame'
  | 'plug' | 'car' | 'droplet' | 'sprout' | 'fuel' | 'wind' | 'box' | 'hash'

/** Kategorie-Farben; dieselbe Farbe in Zahlen, Ringen und Diagrammen. */
export type ColorKey = 'pv' | 'netz' | 'einsp' | 'speicher' | 'wp' | 'wb' | 'haus' | 'wasser'

/** ISO-Datum 'YYYY-MM-DD' */
export type IsoDate = string

export interface Reading {
  id: string
  date: IsoDate
  time?: string
  /** Zählerstände: eingebaute Zähler unter ihrem Schlüssel, eigene Zähler unter ihrer ID. */
  values: Record<string, number | undefined>
}

export interface Period {
  id: string
  from: IsoDate
  to?: IsoDate
}

export interface Tariff extends Period {
  kind: 'haushalt' | 'wp'
  /** ct/kWh */
  arbeitspreis: number
  /** €/Monat */
  grundgebuehr: number
  anbieter?: string
  notiz?: string
  /** Kündigungsfrist in Wochen vor Vertragsende (`to`). */
  fristWochen?: number
}

export interface FeedIn extends Period {
  /** ct/kWh */
  ct: number
}

/** Monatlicher Abschlag: fällig ab `from` jeden Monat am selben Tag, bis `to`. */
export interface Abschlag extends Period {
  betrag: number
}

/** Einmalige Zahlung, z. B. Bonus oder Gutschrift des Versorgers. */
export interface Sonderzahlung {
  id: string
  date: IsoDate
  /** € (immer positiv) */
  betrag: number
  /** 'bekommen' = Geld an mich, 'bezahlt' = Geld von mir */
  richtung: 'bekommen' | 'bezahlt'
  /** Zuordnung zur Bilanz */
  bereich: 'strom' | 'einspeisung'
  notiz?: string
}

/**
 * Eintrag für die Gesamtrechnung: Werte aus der WechselRichter-App und der Wallbox.
 * „Gesamt“ = durchlaufender Stand seit Inbetriebnahme; „seit 1.1.“ = Jahreswert.
 * Sind beide da, ergibt sich daraus auch der Stand am 1. Januar.
 */
export interface GesamtEintrag {
  id: string
  date: IsoDate
  pv?: number
  pvJahr?: number
  haus?: number
  hausJahr?: number
  wb?: number
  wbJahr?: number
  wp?: number
  wpJahr?: number
  notiz?: string
}

/** Vorjahr für die Amortisation, aus alten Abrechnungen eingetragen. */
export interface Vorjahr {
  id: string
  jahr: number
  /** PV-Ertrag kWh */
  pv: number
  /** Netzbezug kWh */
  bezug: number
  /** Einspeisung kWh */
  einsp: number
  /** Arbeitspreis ct/kWh */
  ap: number
  /** Einspeisevergütung ct/kWh */
  ct: number
}

export interface MeterChange {
  id: string
  meter: string
  date: IsoDate
  endOld: number
  startNew: number
}

/** Preisbestandteil eines eigenen Zählers, z. B. „Abwasser 2,85 €/m³“. */
export interface PricePart extends Period {
  name: string
  /** € pro Einheit */
  preis: number
  /** Mengenbasis: diese Menge minus die Menge eines anderen Zählers (z. B. Gartenwasser). */
  minus?: string
}

export interface CustomCosts {
  grund: (Period & { eurMonat: number })[]
  parts: PricePart[]
  abschlaege: Abschlag[]
  anbieter?: string
  vertragEnde?: IsoDate
  fristWochen?: number
}

export interface MeterConf {
  /** Schlüssel des eingebauten Zählers oder ID des eigenen Zählers */
  id: string
  builtin: boolean
  group: GroupKey
  name: string
  /** Woher der Wert kommt, z. B. „Hauptzähler“ */
  hint?: string
  icon: IconKey
  color: ColorKey
  unit: string
  decimals: number
  active: boolean
  order: number
  required?: boolean
  costs?: CustomCosts
}

export type SplitMethod = 'saison' | 'anteilig' | 'wbZuerst'
export type RangeTab = 'last' | 'monat' | 'halb' | 'jahr' | 'zwei' | 'custom'
export type View = 'overview' | 'dash' | 'entry' | 'history' | 'admin'

export interface House {
  plz?: string
  ort?: string
  lat?: number
  lon?: number
  kwp?: number
  /** Grad, 0 = Süd */
  azimut?: number
  neigung?: number
  inbetrieb?: IsoDate
  speicherKwh?: number
  investPv?: number
  investSpeicher?: number
  wpModell?: string
  flaeche?: number
  personen?: number
  autoModell?: string
  autoAkku?: number
}

export type Daemmung = 'unsaniert' | 'teilsaniert' | 'gut' | 'neubau' | 'passiv'
export type HeizSystem = 'oelAlt' | 'oelNeu' | 'gas' | 'pellets' | 'fernwaerme'

/** Annahmen für den Vergleich mit anderen Heizungen (alles einstellbar im Meisterbereich). */
export interface HeizSettings {
  /** Jahresarbeitszahl der Wärmepumpe (Wärme ÷ Strom) */
  jaz: number
  daemmung: Daemmung
  /** Warmwasser läuft über die Wärmepumpe */
  warmwasser: boolean
  /** geschätzter PV-Anteil am WP-Strom je Monat (0…1), Index 0 = Januar */
  pvAnteil: number[]
  /** Preise */
  oelProLiter: number
  gasCt: number
  gasGrundJahr: number
  pelletsProTonne: number
  fernwaermeCt: number
  fernwaermeGrundJahr: number
  /** Wartung inkl. Schornsteinfeger, € pro Jahr */
  wartung: Record<HeizSystem | 'wp', number>
  /** Jahresnutzungsgrad je System */
  eta: Record<HeizSystem, number>
  /** Systeme im Vergleich */
  systeme: HeizSystem[]
}

export const DEFAULT_HEIZ: HeizSettings = {
  jaz: 3.2,
  daemmung: 'gut',
  warmwasser: true,
  pvAnteil: [0.03, 0.06, 0.18, 0.35, 0.5, 0.6, 0.6, 0.55, 0.4, 0.2, 0.06, 0.03],
  oelProLiter: 1.0,
  gasCt: 11.5,
  gasGrundJahr: 180,
  pelletsProTonne: 330,
  fernwaermeCt: 15,
  fernwaermeGrundJahr: 320,
  wartung: { wp: 150, oelAlt: 260, oelNeu: 240, gas: 190, pellets: 380, fernwaerme: 60 },
  eta: { oelAlt: 0.78, oelNeu: 0.93, gas: 0.92, pellets: 0.85, fernwaerme: 0.98 },
  systeme: ['oelAlt', 'oelNeu', 'gas', 'pellets', 'fernwaerme'],
}

/** Annahmen für den SG-Ready-Rechner (WP-Strom in Sonnenstunden verschieben). */
export interface SgSettings {
  /** Anteil der Einspeisung, den die WP zeitlich und leistungsmäßig nutzen kann */
  nutzbar: number
  /** Anteil des Heizstroms, der sich per Sollwertanhebung in die Mittagsstunden verschieben lässt */
  heizAnteil: number
  /** Anteil des Warmwassers, der heute schon in Sonnenstunden läuft */
  wwSchonSonne: number
  /** Mehrverbrauch durch höhere Temperaturen beim Vorheizen */
  verlust: number
  /** Arbeitszahl beim Warmwasser */
  jazWW: number
  /** Nachrüstkosten (Verdrahtung, Relais, ggf. Energiemanager), € */
  kosten: number
}

export const DEFAULT_SG: SgSettings = { nutzbar: 0.6, heizAnteil: 0.3, wwSchonSonne: 0.3, verlust: 0.15, jazWW: 2.6, kosten: 400 }

export interface Settings {
  onboarded: boolean
  showTime: boolean
  yoy: boolean
  theme: 'dark' | 'light' | 'system'
  splitMethod: SplitMethod
  /** WP-Faktor je Monat, Index 0 = Januar */
  factors: number[]
  /** Eigener WP-Tarif: WP-Zähler ist eigener Netzanschluss, Z_bezug enthält die WP nicht. */
  wpTarifAktiv: boolean
  wpTarifSeit?: IsoDate
  advice: {
    wpAp?: number
    wpGrund?: number
    zaehlerJahr?: number
    m1Pauschale?: number
    m1Mehrkosten?: number
    m2Reduktion?: number
  }
  demo?: boolean
  house: House
  groupOrder: GroupKey[]
  splash: boolean
  /** Sekunden */
  splashDauer: number
  startView: 'overview' | 'dash' | 'entry'
  defaultRange: RangeTab
  /** -1 = automatisch */
  kwhDecimals: number
  mwh: boolean
  haptics: boolean
  /** °C */
  heizgrenze: number
  /** Toleranz der Plausibilität WechselRichter vs. Zähler, z. B. 0,03 */
  toleranz: number
  markCalc: boolean
  reminder: boolean
  reminderTime: string
  dueDot: boolean
  /** Vorlauf des Vertragsende-Hinweises in Wochen */
  contractLead: number
  /** Weggewischte Hinweise: Schlüssel → Datum */
  dismissed: Record<string, IsoDate>
  heiz: HeizSettings
  sg: SgSettings
}

export const DEFAULT_FACTORS = [0, 0, 0.3, 0.6, 1, 1, 1, 1, 0.6, 0.3, 0, 0]
export const DEFAULT_GROUP_ORDER: GroupKey[] = ['haupt', 'wr', 'wp', 'wb', 'eigene', 'auto']

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  showTime: false,
  yoy: true,
  theme: 'dark',
  splitMethod: 'saison',
  factors: DEFAULT_FACTORS,
  wpTarifAktiv: false,
  advice: {},
  house: {},
  groupOrder: DEFAULT_GROUP_ORDER,
  splash: true,
  splashDauer: 1,
  startView: 'overview',
  defaultRange: 'jahr',
  kwhDecimals: 2,
  mwh: false,
  haptics: true,
  heizgrenze: 15,
  toleranz: 0.03,
  markCalc: true,
  reminder: false,
  reminderTime: '18:00',
  dueDot: true,
  contractLead: 8,
  dismissed: {},
  heiz: DEFAULT_HEIZ,
  sg: DEFAULT_SG,
}

export interface Model {
  readings: Reading[]
  changes: MeterChange[]
  tariffs: Tariff[]
  feedins: FeedIn[]
  abschlaege: Abschlag[]
  feedinAbschlaege: Abschlag[]
  sonderzahlungen: Sonderzahlung[]
  gesamt: GesamtEintrag[]
  vorjahre: Vorjahr[]
  meters: MeterConf[]
  settings: Settings
}
