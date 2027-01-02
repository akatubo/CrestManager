/** Where a property is and what it is like. Shared by the forms, the pages and the server, so nothing heavy is imported here. */

/** Every state, with towns to suggest. Any town can be typed. */
export const CITIES = {
  Abia: ["Umuahia", "Aba", "Ohafia"],
  Adamawa: ["Yola", "Mubi", "Numan"],
  "Akwa Ibom": ["Uyo", "Eket", "Ikot Ekpene"],
  Anambra: ["Awka", "Onitsha", "Nnewi"],
  Bauchi: ["Bauchi", "Azare", "Misau"],
  Bayelsa: ["Yenagoa", "Ogbia", "Brass"],
  Benue: ["Makurdi", "Gboko", "Otukpo"],
  Borno: ["Maiduguri", "Biu"],
  "Cross River": ["Calabar", "Ikom", "Ogoja"],
  Delta: ["Asaba", "Warri", "Sapele", "Ughelli", "Effurun"],
  Ebonyi: ["Abakaliki", "Afikpo"],
  Edo: ["Benin City", "Ekpoma", "Auchi"],
  Ekiti: ["Ado Ekiti", "Ikere Ekiti"],
  Enugu: ["Enugu", "Nsukka"],
  FCT: ["Abuja", "Gwagwalada", "Kubwa", "Lugbe", "Kuje", "Bwari"],
  Gombe: ["Gombe", "Kaltungo"],
  Imo: ["Owerri", "Orlu", "Okigwe"],
  Jigawa: ["Dutse", "Hadejia"],
  Kaduna: ["Kaduna", "Zaria", "Kafanchan"],
  Kano: ["Kano", "Wudil"],
  Katsina: ["Katsina", "Funtua", "Daura"],
  Kebbi: ["Birnin Kebbi", "Argungu"],
  Kogi: ["Lokoja", "Okene", "Kabba"],
  Kwara: ["Ilorin", "Offa"],
  Lagos: ["Lagos", "Ikeja", "Lekki", "Ikorodu", "Badagry", "Epe"],
  Nasarawa: ["Lafia", "Keffi", "Karu"],
  Niger: ["Minna", "Suleja", "Bida"],
  Ogun: ["Abeokuta", "Sagamu", "Ijebu Ode", "Ota", "Mowe"],
  Ondo: ["Akure", "Ondo", "Owo"],
  Osun: ["Osogbo", "Ile-Ife", "Ilesa", "Ede"],
  Oyo: ["Ibadan", "Ogbomoso", "Oyo"],
  Plateau: ["Jos", "Bukuru"],
  Rivers: ["Port Harcourt", "Obio-Akpor", "Bonny"],
  Sokoto: ["Sokoto", "Tambuwal"],
  Taraba: ["Jalingo", "Wukari"],
  Yobe: ["Damaturu", "Potiskum"],
  Zamfara: ["Gusau", "Kaura Namoda"],
} as const satisfies Record<string, readonly string[]>;
export type State = keyof typeof CITIES;
export const STATES = Object.keys(CITIES) as [State, ...State[]];
export const stateLabel = (state: string) => (state === "FCT" ? "FCT (Abuja)" : state);

export const BUILDING_TYPES = { flats: "Block of flats", duplex: "Duplex", bungalow: "Bungalow", terrace: "Terrace", mixed_use: "Mixed use" } as const;
export type BuildingType = keyof typeof BUILDING_TYPES;
export const FACILITIES = {
  generator: "Generator", solar: "Solar or inverter", prepaid_meter: "Prepaid meter", borehole: "Borehole", security: "Security",
  gated: "Gated", parking: "Parking", lift: "Lift", cctv: "CCTV",
} as const;
export type Facility = keyof typeof FACILITIES;

export const MAX_FLOORS = 100, FIRST_YEAR = 1850;
/** A building still going up can have a year a little ahead. */
export const lastYear = () => new Date().getFullYear() + 5;
export const isPhone = (text: string) => /^\+?[\d\s()-]{7,20}$/.test(text.trim());

type Placed = { address?: string | null; region?: string | null; city?: string | null; state?: string | null };
/** Joins the parts, leaving out any that an earlier one already ends with or repeats. */
const join = (parts: (string | null | undefined)[]) => {
  const said = new Set<string>(), kept: string[] = [];
  for (const part of parts) {
    const pieces = (part ?? "").split(",").map((piece) => piece.trim()).filter(Boolean);
    if (!pieces.length || (kept.length && pieces.every((piece) => said.has(piece.toLowerCase())))) continue;
    pieces.forEach((piece) => said.add(piece.toLowerCase()));
    kept.push(pieces.join(", "));
  }
  return kept.join(", ");
};
/** The whole address: "14 Awolowo Avenue, Bodija, Ibadan, Oyo" */
export const placeOf = (property: Placed) => join([property.address, property.region, property.city, property.state]);
/** Roughly where it is: "Bodija, Ibadan" */
export const areaOf = (property: Placed) => join(property.region && property.city ? [property.region, property.city] : [property.region || property.city, property.state]);

const NAMED = /^(unit|flat|apartment|apt|room|suite|shop|office|house|block|studio|penthouse|duplex|bungalow|villa|chalet|store|bq|boys)\b/i;
/** "unit 4", but "Flat 4" when that is already what it is called. Starts with a capital when `first` is set. */
export const unitName = (number: string | null | undefined, first = false) => {
  const name = (number ?? "").trim();
  return NAMED.test(name) ? name : `${first ? "Unit" : "unit"} ${name}`.trim();
};
/** What fits on a small tile: "3" for "Flat 3". */
export const shortUnit = (number: string) => number.trim().replace(NAMED, "").trim() || number.trim();
