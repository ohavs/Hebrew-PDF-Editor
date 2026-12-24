/** The names Word knows typefaces by, from the names files give them. */
const KNOWN: Array<[RegExp, string]> = [
  [/^arialmt|^arial(?!.*narrow)|liberationsans(?!narrow)|helvetica|arimo|nimbussan/i, 'Arial'], [/arialnarrow|liberationsansnarrow/i, 'Arial Narrow'], [/timesnewroman|^times|liberationserif|tinos|nimbusrom/i, 'Times New Roman'], [/couriernew|^courier|liberationmono|cousine/i, 'Courier New'],
  [/calibrilight/i, 'Calibri Light'], [/calibri|carlito/i, 'Calibri'], [/cambriamath/i, 'Cambria Math'], [/cambria|caladea/i, 'Cambria'], [/segoeui/i, 'Segoe UI'], [/tahoma/i, 'Tahoma'], [/verdana/i, 'Verdana'], [/georgia/i, 'Georgia'], [/trebuchet/i, 'Trebuchet MS'], [/garamond(?!premier)/i, 'Garamond'], [/palatino|palladio|^p052|pagella|bookantiqua/i, 'Palatino Linotype'], [/century?sch|newcentury|^c059|gyreschola/i, 'Century Schoolbook'], [/bookman/i, 'Bookman Old Style'], [/consolas/i, 'Consolas'], [/comicsans/i, 'Comic Sans MS'], [/centurygothic/i, 'Century Gothic'], [/symbolmt|^symbol/i, 'Symbol'], [/aptosdisplay/i, 'Aptos Display'], [/aptos/i, 'Aptos'],
  [/davidlibre/i, 'David Libre'], [/davidclm/i, 'David CLM'], [/^david/i, 'David'], [/frankruhl(libre)/i, 'Frank Ruhl Libre'], [/frankruehl|frankruhl/i, 'FrankRuehl'], [/^miriamlibre/i, 'Miriam Libre'], [/miriamfixed/i, 'Miriam Fixed'], [/^miriam/i, 'Miriam'], [/narkisim/i, 'Narkisim'], [/gisha/i, 'Gisha'], [/levenim/i, 'Levenim MT'], [/^rod/i, 'Rod'], [/guttman/i, 'Guttman Yad'], [/aharoni/i, 'Aharoni'], [/notosanshebrew/i, 'Noto Sans Hebrew'], [/notoserifhebrew/i, 'Noto Serif Hebrew'], [/opensans/i, 'Open Sans'], [/secularone/i, 'Secular One'], [/varelaround/i, 'Varela Round'],
]
/** Typefaces that come with Windows or with Word. */
const HOME = /^(arial( narrow| black)?|times new roman|courier new|calibri( light)?|cambria( math)?|segoe ui.*|tahoma|verdana|georgia|trebuchet ms|garamond|aptos( display)?|david|frankruehl|miriam( fixed)?|narkisim|gisha|levenim mt|rod|aharoni|guttman .*|symbol|wingdings.*|consolas|comic sans ms|century gothic|century schoolbook|candara|corbel|constantia|palatino linotype|book antiqua|bookman old style|franklin gothic.*|impact|lucida .*|rockwell|gill sans mt|tw cen mt|sylfaen|ink free|bahnschrift|ebrima|leelawadee ui|nirmala ui|ms gothic|yu gothic|simsun|malgun gothic)$/i
export const isHome = (family: string) => HOME.test(family)
/** One of the typefaces that every computer has, for a font that does not say its name. */
export const plainFont = (serif: boolean) => serif ? 'Times New Roman' : 'Arial'

export function familyOf(name: string, serif = false): string {
  const bare = name.replace(/^[A-Z]{6}\+/, '').replace(/[\s_]/g, ''), known = KNOWN.find(([r]) => r.test(bare))
  if (known) return known[1]
  // Without the weight at its end, and with its words apart
  const family = bare.replace(/[-,](?:.*)$/, '').replace(/(PS)?MT$|PS$/, '').replace(/(Regular|Bold|Italic|Oblique|Light|Medium|Semi[Bb]old|Black|Heavy|Book|Roman)+$/, '')
  if (family.length < 3 || /^(g_d|cid|font|f\d|t\d|type3|glyphless)/i.test(family) || /\d{3,}/.test(family)) return plainFont(serif)
  return family.replace(/([a-z])([A-Z])/g, '$1 $2').trim()
}
