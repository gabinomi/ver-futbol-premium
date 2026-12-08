import { COUNTRY_DICT, esFutbolReal } from './flags'

export interface EnrichedMatchData {
  homeTeam: string
  awayTeam: string
  homeLogo: string
  awayLogo: string
  homeColor: string | null
  awayColor: string | null
  homeScore: string | null
  awayScore: string | null
  matchState: 'pre' | 'in' | 'post'
  matchDetail: string | null
  leagueLogo: string | null
}

interface ParsedEspnTeam {
  displayName: string
  shortDisplayName: string
  name: string
  abbreviation: string
  logo: string | null
  color: string | null
  score: string | null
}

interface ParsedEspnEvent {
  id: string
  utcMinutes: number | null
  utcDateMs: number | null
  leagueSlug: string
  leagueName: string
  leagueLogo: string | null
  state: 'pre' | 'in' | 'post'
  detail: string | null
  home: ParsedEspnTeam
  away: ParsedEspnTeam
}

// Ligas principales de fútbol en ESPN (se consultan en paralelo junto al feed global)
const PRIORITY_SOCCER_SLUGS = [
  'uefa.champions',
  'uefa.europa',
  'uefa.europa.conf',
  'uefa.nations',
  'conmebol.libertadores',
  'conmebol.sudamericana',
  'arg.1',
  'arg.copa',
  'esp.1',
  'esp.2',
  'eng.1',
  'eng.2',
  'ita.1',
  'ger.1',
  'fra.1',
  'bra.1',
  'col.1',
  'mex.1',
  'usa.1',
  'fifa.world',
  'fifa.friendly',
]

// Alias frecuentes de clubes (agenda en español / abreviaturas -> nombre estándar)
const TEAM_ALIASES: Record<string, string> = {
  'psg': 'paris saint germain',
  'paris sg': 'paris saint germain',
  'man city': 'manchester city',
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'bayern munchen': 'bayern munich',
  'bayern': 'bayern munich',
  'slavia praha': 'slavia prague',
  'sparta praha': 'sparta prague',
  'spurs': 'tottenham hotspur',
  'tottenham': 'tottenham hotspur',
  'wolves': 'wolverhampton wanderers',
  'west ham': 'west ham united',
  'newcastle': 'newcastle united',
  'brighton': 'brighton and hove albion',
  'nottm forest': 'nottingham forest',
  'nottingham': 'nottingham forest',
  'sheffield utd': 'sheffield united',
  'atleti': 'atletico madrid',
  'atl madrid': 'atletico madrid',
  'atletico de madrid': 'atletico madrid',
  'ath bilbao': 'athletic club',
  'athletic bilbao': 'athletic club',
  'inter milan': 'internazionale',
  'ac milan': 'ac milan',
  'milan': 'ac milan',
  'roma': 'as roma',
  'lazio': 'ss lazio',
  'sporting': 'sporting cp',
  'sporting lisboa': 'sporting cp',
  'porto': 'fc porto',
  'olympiakos': 'olympiacos',
  'estrella roja': 'crvena zvezda',
  'red star': 'crvena zvezda',
  'kobenhavn': 'fc copenhagen',
  'copenhague': 'fc copenhagen',
  'boca': 'boca juniors',
  'river': 'river plate',
  'racing': 'racing club',
  'velez': 'velez sarsfield',
  'estudiantes': 'estudiantes de la plata',
  'estudiantes lp': 'estudiantes de la plata',
  'central cordoba': 'central cordoba sde',
  'atletico tucuman': 'atletico tucuman',
  'talleres': 'talleres cordoba',
  'instituto': 'instituto cordoba',
  'gimnasia': 'gimnasia la plata',
  'gimnasia lp': 'gimnasia la plata',
  'argentinos': 'argentinos juniors',
  'barracas': 'barracas central',
  'union': 'union santa fe',
  'defensa': 'defensa y justicia',
  'newells': 'newell s old boys',
  'rosario': 'rosario central',
  'belgrano': 'belgrano cordoba',
  'tigre': 'tigre',
  'sarmiento': 'sarmiento junin',
  'usa': 'united states',
  'eeuu': 'united states',
  'ee uu': 'united states',
  'estados unidos': 'united states',
  'inglaterra': 'england',
  'espana': 'spain',
  'alemania': 'germany',
  'francia': 'france',
  'italia': 'italy',
  'brasil': 'brazil',
  'paises bajos': 'netherlands',
  'holanda': 'netherlands',
  'escocia': 'scotland',
  'gales': 'wales',
  'suiza': 'switzerland',
  'suecia': 'sweden',
  'dinamarca': 'denmark',
  'noruega': 'norway',
  'belgica': 'belgium',
  'croacia': 'croatia',
  'polonia': 'poland',
  'ucrania': 'ukraine',
  'turquia': 'turkey',
  'marruecos': 'morocco',
  'japon': 'japan',
  'corea del sur': 'south korea',
  'arabia saudita': 'saudi arabia',
}

// Palabras genéricas de clubes que no aportan identidad al comparar tokens
const STOP_WORDS = new Set([
  'fc', 'cf', 'sc', 'ac', 'ca', 'cd', 'sd', 'ud', 'rc', 'as', 'ss',
  'fk', 'sk', 'bk', 'if', 'ik', 'afc', 'de', 'del', 'la', 'el',
  'los', 'las', 'club',
])

// Caché en memoria de ESPN (60s) para no consultar en cada request
const CACHE_TTL_MS = 60_000
let cachedPool: ParsedEspnEvent[] = []
let cacheTimestamp = 0
let inflightFetch: Promise<ParsedEspnEvent[]> | null = null

function cleanText(s: string = ''): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’.\-_]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function applyAliasesAndDict(raw: string): string {
  let n = cleanText(raw)
  if (!n) return ''
  if (TEAM_ALIASES[n]) return TEAM_ALIASES[n]

  for (const [es, en] of Object.entries(COUNTRY_DICT)) {
    const esClean = cleanText(es)
    if (!esClean) continue
    if (n === esClean) return cleanText(en)
    const regex = new RegExp(`\\b${esClean}\\b`, 'g')
    n = n.replace(regex, cleanText(en))
  }
  return TEAM_ALIASES[n] || n
}

function significantTokens(normalized: string): string[] {
  const all = normalized.split(' ').filter(Boolean)
  const filtered = all.filter(w => w.length >= 2 && !STOP_WORDS.has(w))
  return filtered.length > 0 ? filtered : all
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j]
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1])
      }
      prev = temp
    }
  }
  return dp[b.length]
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) {
    return Math.min(a.length, b.length) / Math.max(a.length, b.length) >= 0.65 ? 0.9 : 0.78
  }
  const maxLen = Math.max(a.length, b.length)
  if (maxLen < 3) return 0
  const dist = levenshtein(a, b)
  const sim = 1 - dist / maxLen
  return sim >= 0.72 ? sim : 0
}

function compareTeamStrings(agendaRaw: string, espnTeam: ParsedEspnTeam): number {
  const agendaNorm = applyAliasesAndDict(agendaRaw)
  if (!agendaNorm) return 0

  const candidates = [
    espnTeam.displayName,
    espnTeam.shortDisplayName,
    espnTeam.name,
  ].filter(Boolean)

  let best = 0

  // Chequear abreviatura exacta (ej: "PSG" === "PSG", "AEK" === "AEK")
  if (espnTeam.abbreviation && cleanText(espnTeam.abbreviation) === cleanText(agendaRaw)) {
    best = Math.max(best, 0.88)
  }

  const aTokens = significantTokens(agendaNorm)

  for (const cand of candidates) {
    const candNorm = cleanText(cand)
    if (!candNorm) continue
    if (agendaNorm === candNorm) return 1

    if (agendaNorm.length >= 4 && candNorm.length >= 4 && (candNorm.includes(agendaNorm) || agendaNorm.includes(candNorm))) {
      best = Math.max(best, 0.9)
    }

    const cTokens = significantTokens(candNorm)
    if (!aTokens.length || !cTokens.length) continue

    let matchedScore = 0
    for (const at of aTokens) {
      let topTokenSim = 0
      for (const ct of cTokens) {
        topTokenSim = Math.max(topTokenSim, tokenSimilarity(at, ct))
      }
      matchedScore += topTokenSim
    }

    // Cobertura ponderada hacia el nombre con menos tokens (ej: "Roma" vs "AS Roma")
    const coverageA = matchedScore / aTokens.length
    const coverageC = matchedScore / cTokens.length
    const combined = Math.max(coverageA * 0.7 + coverageC * 0.3, Math.min(coverageA, coverageC))
    best = Math.max(best, combined)
  }

  return Math.min(1, best)
}

/**
 * Extrae liga y ambos equipos de títulos como:
 * - "UEFA Champions League: Bayern München vs Slavia Praha"
 * - "Liga 1: Universitario vs Alianza Lima - Final-Ida"
 * - "Australia vs Egipto | *Dieciseisavos de final"
 */
export function parseFootballTeams(title: string, category?: string): { league: string; home: string; away: string } | null {
  if (!title || !esFutbolReal(title, category)) return null

  const colonIdx = title.indexOf(':')
  const league = colonIdx !== -1 ? title.substring(0, colonIdx).trim() : (category || '')
  let matchPart = colonIdx !== -1 ? title.substring(colonIdx + 1).trim() : title.trim()

  // Quitar sufijos informativos posteriores (| *..., - Final..., [HD], etc.)
  matchPart = matchPart
    .split('|')[0]
    .split('*')[0]
    .replace(/\s+-\s+(final|ida|vuelta|semifinal|cuartos|octavos|dieciseisavos|fecha|jornada|grupo|playoff).*$/i, '')
    .replace(/\s*[\(\[](ida|vuelta|final|femenino|fem|sub\s*\d+|u\d+|hd|4k|live|en vivo)[\)\]]\s*/gi, ' ')
    .trim()

  // Separadores estándar: vs / vs. / v / @
  let parts = matchPart.split(/\s+(?:vs\.?|v\.?|@)\s+/i)
  if (parts.length < 2) {
    parts = matchPart.split(/\s+-\s+/)
  }
  if (parts.length < 2) return null

  const home = parts[0].trim()
  const away = parts.slice(1).join(' ').trim()
  if (home.length < 2 || away.length < 2) return null

  return { league, home, away }
}

function normalizeHexColor(hex?: string | null): string | null {
  if (!hex) return null
  const cleaned = hex.replace(/^#/, '').trim()
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned}` : null
}

function parseEspnEvents(rawEvents: any[], slug: string, leagueName: string, leagueLogo: string | null): ParsedEspnEvent[] {
  const result: ParsedEspnEvent[] = []
  for (const ev of rawEvents || []) {
    const comp = ev.competitions?.[0]
    const competitors = comp?.competitors || []
    const homeComp = competitors.find((c: any) => c.homeAway === 'home') || competitors[0]
    const awayComp = competitors.find((c: any) => c.homeAway === 'away') || competitors[1]
    if (!homeComp?.team || !awayComp?.team) continue

    const homeLogo = homeComp.team.logo || null
    const awayLogo = awayComp.team.logo || null
    if (!homeLogo || !awayLogo) continue

    let utcMinutes: number | null = null
    let utcDateMs: number | null = null
    if (ev.date) {
      const d = new Date(ev.date)
      if (!Number.isNaN(d.getTime())) {
        utcMinutes = d.getUTCHours() * 60 + d.getUTCMinutes()
        utcDateMs = d.getTime()
      }
    }

    const stateRaw = ev.status?.type?.state
    const state: 'pre' | 'in' | 'post' =
      stateRaw === 'in' || stateRaw === 'post' ? stateRaw : 'pre'

    result.push({
      id: String(ev.id),
      utcMinutes,
      utcDateMs,
      leagueSlug: slug,
      leagueName,
      leagueLogo,
      state,
      detail: ev.status?.type?.shortDetail || null,
      home: {
        displayName: homeComp.team.displayName || homeComp.team.name || '',
        shortDisplayName: homeComp.team.shortDisplayName || '',
        name: homeComp.team.name || '',
        abbreviation: homeComp.team.abbreviation || '',
        logo: homeLogo,
        color: normalizeHexColor(homeComp.team.color) || normalizeHexColor(homeComp.team.alternateColor),
        score: homeComp.score !== undefined && homeComp.score !== null ? String(homeComp.score) : null,
      },
      away: {
        displayName: awayComp.team.displayName || awayComp.team.name || '',
        shortDisplayName: awayComp.team.shortDisplayName || '',
        name: awayComp.team.name || '',
        abbreviation: awayComp.team.abbreviation || '',
        logo: awayLogo,
        color: normalizeHexColor(awayComp.team.color) || normalizeHexColor(awayComp.team.alternateColor),
        score: awayComp.score !== undefined && awayComp.score !== null ? String(awayComp.score) : null,
      },
    })
  }
  return result
}

async function fetchLeagueEvents(slug: string): Promise<ParsedEspnEvent[]> {
  try {
    const limit = slug === 'all' ? 500 : 50
    const res = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?limit=${limit}`,
      {
        headers: { 'Accept': 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(3500),
      }
    )
    if (!res.ok) return []
    const data = await res.json()
    const leagueObj = data.leagues?.[0]
    const logos = leagueObj?.logos || []
    const darkLogo = logos.find((l: any) => Array.isArray(l.rel) && l.rel.includes('dark'))
    const leagueLogo = slug === 'all' ? null : (darkLogo?.href || logos[0]?.href || null)
    const leagueName = slug === 'all' ? '' : (leagueObj?.name || '')
    return parseEspnEvents(data.events || [], slug, leagueName, leagueLogo)
  } catch {
    return []
  }
}

export async function getEspnFootballPool(): Promise<ParsedEspnEvent[]> {
  const now = Date.now()
  if (cachedPool.length > 0 && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedPool
  }
  if (inflightFetch) {
    return inflightFetch
  }

  inflightFetch = (async () => {
    try {
      const slugsToFetch = [...PRIORITY_SOCCER_SLUGS, 'all']
      const batches = await Promise.allSettled(slugsToFetch.map(fetchLeagueEvents))

      // Deduplicar por id priorizando entradas de ligas específicas (que traen leagueLogo exacto)
      const byId = new Map<string, ParsedEspnEvent>()
      for (const batch of batches) {
        if (batch.status !== 'fulfilled') continue
        for (const ev of batch.value) {
          const existing = byId.get(ev.id)
          if (!existing || (!existing.leagueLogo && ev.leagueLogo)) {
            byId.set(ev.id, ev)
          }
        }
      }

      const merged = Array.from(byId.values())
      if (merged.length > 0) {
        cachedPool = merged
        cacheTimestamp = Date.now()
      }
      return cachedPool
    } finally {
      inflightFetch = null
    }
  })()

  return inflightFetch
}

function getTimeDiffMinutes(agendaTimeUtcMinus5: string, espnUtcMinutes: number | null): number | null {
  if (!agendaTimeUtcMinus5 || !agendaTimeUtcMinus5.includes(':') || espnUtcMinutes === null) return null
  const [h, m] = agendaTimeUtcMinus5.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  const agendaUtcMinutes = ((h + 5) % 24) * 60 + m
  let diff = Math.abs(agendaUtcMinutes - espnUtcMinutes)
  if (diff > 720) diff = 1440 - diff
  return diff
}

export function matchFootballEventWithEspn(
  title: string,
  time: string,
  category: string | undefined,
  espnPool: ParsedEspnEvent[]
): EnrichedMatchData | null {
  if (!espnPool || espnPool.length === 0) return null
  const parsed = parseFootballTeams(title, category)
  if (!parsed) return null

  const leagueLower = cleanText(parsed.league)

  let bestScore = 0
  let bestCandidate: { ev: ParsedEspnEvent; swapped: boolean; s1: number; s2: number; timeDiff: number | null } | null = null

  for (const ev of espnPool) {
    // Orden normal (home=ev.home, away=ev.away)
    const hSimNormal = compareTeamStrings(parsed.home, ev.home)
    const aSimNormal = compareTeamStrings(parsed.away, ev.away)
    // Orden invertido por si la agenda invierte local/visitante
    const hSimSwap = compareTeamStrings(parsed.home, ev.away)
    const aSimSwap = compareTeamStrings(parsed.away, ev.home)

    const normalMin = Math.min(hSimNormal, aSimNormal)
    const swapMin = Math.min(hSimSwap, aSimSwap)
    const normalSum = hSimNormal + aSimNormal
    const swapSum = hSimSwap + aSimSwap

    const swapped = swapSum > normalSum + 0.05 || (Math.abs(swapSum - normalSum) <= 0.05 && swapMin > normalMin)
    const s1 = swapped ? hSimSwap : hSimNormal
    const s2 = swapped ? aSimSwap : aSimNormal

    // Descartar rápidamente si ninguno de los dos equipos se parece
    if (s1 < 0.45 && s2 < 0.45) continue

    const timeDiff = getTimeDiffMinutes(time, ev.utcMinutes)
    let timeBonus = 0
    if (timeDiff !== null) {
      if (timeDiff <= 30) timeBonus = 0.25
      else if (timeDiff <= 90) timeBonus = 0.1
      else if (timeDiff > 240) timeBonus = -0.45
    }

    let leagueBonus = 0
    if (leagueLower && ev.leagueName) {
      const espnLeagueNorm = cleanText(ev.leagueName)
      if (espnLeagueNorm.includes(leagueLower) || leagueLower.includes(espnLeagueNorm)) {
        leagueBonus = 0.1
      }
    }

    const totalScore = s1 + s2 + timeBonus + leagueBonus
    if (totalScore > bestScore) {
      bestScore = totalScore
      bestCandidate = { ev, swapped, s1, s2, timeDiff }
    }
  }

  if (!bestCandidate) return null

  const { ev, swapped, s1, s2, timeDiff } = bestCandidate

  // Reglas estrictas para evitar falsos positivos (ej: equipo masculino vs femenino/reserva)
  const bothGood = s1 >= 0.65 && s2 >= 0.65 && (timeDiff === null || timeDiff <= 180)
  const oneExactWithTightTime =
    (s1 >= 0.85 || s2 >= 0.85) &&
    s1 + s2 >= 1.15 &&
    timeDiff !== null &&
    timeDiff <= 45
  const bothExactAnyTime = s1 >= 0.9 && s2 >= 0.9

  if (!bothGood && !oneExactWithTightTime && !bothExactAnyTime) {
    return null
  }

  const leftTeam = swapped ? ev.away : ev.home
  const rightTeam = swapped ? ev.home : ev.away

  if (!leftTeam.logo || !rightTeam.logo) return null

  return {
    homeTeam: leftTeam.displayName,
    awayTeam: rightTeam.displayName,
    homeLogo: leftTeam.logo,
    awayLogo: rightTeam.logo,
    homeColor: leftTeam.color,
    awayColor: rightTeam.color,
    homeScore: leftTeam.score,
    awayScore: rightTeam.score,
    matchState: ev.state,
    matchDetail: ev.detail,
    leagueLogo: ev.leagueLogo,
  }
}
