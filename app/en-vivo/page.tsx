'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import GlobalNav from '@/components/public/GlobalNav'
import { CANALES, getEnlaceHD, getEnlaceHD2 } from '@/lib/canales-data'
import { detectarBandera, parsearTitulo } from '@/lib/flags'
import { Play, Star } from 'lucide-react'

const DURACION = 5
const MSGS = [
  'El botón se activa al finalizar',
  'Preparando la transmisión...',
  'Verificando disponibilidad...',
  'Listo para reproducir'
]

function hexToRgba(hex: string | null | undefined, alpha: number, fallback: string): string {
  if (!hex) return fallback
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return fallback
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  if ([r, g, b].some(Number.isNaN)) return fallback
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

interface Evento {
  title: string
  time: string
  category: string
  status: string
  link: string
  homeTeam?: string
  awayTeam?: string
  homeLogo?: string
  awayLogo?: string
  homeColor?: string | null
  awayColor?: string | null
  homeScore?: string | null
  awayScore?: string | null
  matchState?: 'pre' | 'in' | 'post'
  matchDetail?: string | null
  leagueLogo?: string | null
}

interface PartidoGrupo {
  title: string
  time: string
  status: string
  links: string[]
  homeTeam?: string
  awayTeam?: string
  homeLogo?: string
  awayLogo?: string
  homeColor?: string | null
  awayColor?: string | null
  homeScore?: string | null
  awayScore?: string | null
  matchState?: 'pre' | 'in' | 'post'
  matchDetail?: string | null
  leagueLogo?: string | null
}

export default function EnVivoPage() {
  const [eventosLive, setEventosLive] = useState<PartidoGrupo[]>([])
  const [cargando, setCargando] = useState(true)

  const [playerSrc, setPlayerSrc] = useState('')
  const [playerTitle, setPlayerTitle] = useState('')
  const [remaining, setRemaining] = useState(DURACION)
  const [done, setDone] = useState(false)
  const [showPlayer, setShowPlayer] = useState(false)
  const playerRef = useRef<HTMLDivElement>(null)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)

  const startContador = () => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    setRemaining(DURACION)
    setDone(false)
    setShowPlayer(false)
    intervalRef.current = setInterval(() => {
      setRemaining(r => {
        if (r <= 1) {
          clearInterval(intervalRef.current!)
          setDone(true)
          return 0
        }
        return r - 1
      })
    }, 1000)
  }

  const reproducir = (url: string, title: string) => {
    setPlayerSrc(url)
    setPlayerTitle(title)
    startContador()
    setTimeout(() => {
      if (playerRef.current) {
        playerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 100)
  }

  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [])

  const cargarDatos = useCallback(async () => {
    setCargando(true)
    try {
      // Fetch Agenda ya enriquecida desde el backend (/api/eventos)
      const resAgenda = await fetch('/api/eventos', { cache: 'no-store' })
      const dataAgenda: Evento[] = await resAgenda.json()
      
      const gruposMap: Record<string, PartidoGrupo> = {}
      if (Array.isArray(dataAgenda)) {
        dataAgenda.forEach(e => {
          if (e.status !== 'en vivo') return
          const key = `${e.title}|${e.time}`
          if (!gruposMap[key]) {
            gruposMap[key] = {
              title: e.title,
              time: e.time,
              status: e.status,
              links: [],
              homeTeam: e.homeTeam,
              awayTeam: e.awayTeam,
              homeLogo: e.homeLogo,
              awayLogo: e.awayLogo,
              homeColor: e.homeColor,
              awayColor: e.awayColor,
              homeScore: e.homeScore,
              awayScore: e.awayScore,
              matchState: e.matchState,
              matchDetail: e.matchDetail,
              leagueLogo: e.leagueLogo,
            }
          }
          gruposMap[key].links.push(e.link)
        })
      }
      const liveGroups = Object.values(gruposMap).sort((a, b) => a.time.localeCompare(b.time))
      setEventosLive(liveGroups)
    } catch (e) {
      console.error(e)
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    cargarDatos()
    const intervalId = setInterval(cargarDatos, 60000) // cada minuto
    return () => clearInterval(intervalId)
  }, [cargarDatos])

  const procesarEnlaces = (linksOriginales: string[], _titulo: string) => {
    // Retornamos una lista de opciones a renderizar
    const opciones: { nombre: string, urlDirecta: string, isHD: boolean, isHD2?: boolean, isPremium: boolean }[] = []
    
    // Primero, opciones normales y HD del propio canal
    linksOriginales.forEach((linkStr, idx) => {
      // Intentamos identificar a qué canal pertenece este link
      let streamParam: string | null = null
      try {
        const urlObj = new URL(linkStr)
        streamParam = urlObj.searchParams.get('stream') || urlObj.searchParams.get('channel')
      } catch {
        streamParam = null
      }
      
      let canalObj = CANALES.find(c => {
        if (!c.enlace.includes('stream=')) return false
        const param = new URL(c.enlace).searchParams.get('stream')
        return param === streamParam
      })

      if (canalObj) {
        // SD Version
        opciones.push({
          nombre: `${canalObj.nombre} (SD)`,
          urlDirecta: linkStr,
          isHD: false,
          isPremium: false
        })

        // HD Version si tiene
        if (canalObj.hd) {
          const hdLink = getEnlaceHD(canalObj)
          if (hdLink) {
            opciones.push({
              nombre: `${canalObj.nombre} HD`,
              urlDirecta: hdLink,
              isHD: true,
              isPremium: true
            })
          }
        }
        
        // HD 2 Version si tiene
        if (canalObj.hd2) {
          const hd2Link = getEnlaceHD2(canalObj)
          if (hd2Link) {
            opciones.push({
              nombre: `${canalObj.nombre} HD 2`,
              urlDirecta: hd2Link,
              isHD: true,
              isHD2: true,
              isPremium: true
            })
          }
        }

        // Lógica especial Colombia para ESPN 1 y ESPN 2
        if (canalObj.nombre === 'ESPN 1') {
          const co = CANALES.find(c => c.nombre === 'ESPN 1 CO')
          if (co && co.hd) {
            opciones.push({
              nombre: 'ESPN 1 CO HD',
              urlDirecta: getEnlaceHD(co)!,
              isHD: true,
              isPremium: true
            })
          }
        } else if (canalObj.nombre === 'ESPN 2') {
          const co = CANALES.find(c => c.nombre === 'ESPN 2 CO')
          if (co && co.hd) {
            opciones.push({
              nombre: 'ESPN 2 CO HD',
              urlDirecta: getEnlaceHD(co)!,
              isHD: true,
              isPremium: true
            })
          }
        }

      } else {
        // Canal genérico / desconocido
        opciones.push({
          nombre: `Opción ${idx + 1}`,
          urlDirecta: linkStr,
          isHD: false,
          isPremium: false
        })
      }
    })

    // Eliminar duplicados exactos si los hubiera
    const unicas = []
    const nombresVistos = new Set()
    for (const op of opciones) {
      if (!nombresVistos.has(op.nombre)) {
        unicas.push(op)
        nombresVistos.add(op.nombre)
      }
    }

    // Ordenar: primero Premium, luego SD
    unicas.sort((a, b) => (a.isPremium === b.isPremium ? 0 : a.isPremium ? -1 : 1))
    return unicas
  }

  return (
    <div className='relative z-10 flex flex-col min-h-screen bg-[#060d1a]'>
      <GlobalNav />
      
      <main className='max-w-[1000px] w-full mx-auto px-4 py-8 flex flex-col flex-1'>
        <div className='flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 pb-4 border-b border-white/10'>
          <div>
            <h1 className='font-barlow text-2xl md:text-3xl font-black uppercase text-white tracking-wide flex items-center gap-3 flex-wrap'>
              Partidos en Vivo
              <span className='px-3 py-1 rounded-full border border-red-500/40 text-red-500 text-[11px] bg-red-500/10 flex items-center gap-2 shadow-[0_0_15px_rgba(220,38,38,0.2)]'>
                <span className='w-2 h-2 rounded-full bg-red-500 animate-pulse' />
                EN DIRECTO
              </span>
            </h1>
            <p className='text-slate-400 text-sm mt-1'>
              Eventos transmitidos en este instante. Selecciona una opción para reproducir.
            </p>
          </div>
          <button 
            onClick={() => cargarDatos()}
            disabled={cargando}
            className='w-full md:w-auto flex items-center justify-center gap-2 px-4 py-2.5 md:py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-sm font-bold text-slate-300 uppercase tracking-widest transition-colors flex-shrink-0'
          >
            {cargando ? 'Actualizando...' : 'Actualizar'}
          </button>
        </div>

        {playerSrc && (
          <div ref={playerRef} className='mb-8 max-w-[1000px] w-full mx-auto bg-[#0a0f1c] rounded-2xl overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.5)] border border-white/10 animate-fade-in'>
            <div className='bg-gradient-to-r from-[#0d2860] to-[#1a3a9a] px-5 py-3 border-b border-white/10 flex items-center justify-between'>
              <h2 className='font-barlow text-lg font-black uppercase text-white tracking-wide truncate pr-4'>{playerTitle}</h2>
              <button onClick={() => setPlayerSrc('')} className='text-[10px] uppercase font-bold tracking-widest text-white/70 hover:text-white transition-colors bg-black/20 hover:bg-black/40 px-3 py-1.5 rounded-lg border border-white/10'>
                Cerrar
              </button>
            </div>
            
            <div className='p-4 md:p-6'>
              {!showPlayer ? (
                <div className='flex flex-col gap-6 max-w-[600px] mx-auto'>
                  <div className='bg-black/40 rounded-xl px-5 py-4 border border-white/5 flex items-center gap-5'>
                    <div className='relative w-16 h-16 flex-shrink-0'>
                      <svg className='w-16 h-16 -rotate-90' viewBox='0 0 80 80'>
                        <circle cx='40' cy='40' r='32' fill='none' stroke='rgba(255,255,255,0.06)' strokeWidth='5' />
                        <circle cx='40' cy='40' r='32' fill='none'
                          stroke={remaining <= 3 ? '#2563eb' : '#dc2626'}
                          strokeWidth='5' strokeLinecap='round'
                          strokeDasharray={2 * Math.PI * 32}
                          strokeDashoffset={(2 * Math.PI * 32) * (1 - (DURACION - remaining) / DURACION)}
                          style={{ transition: 'stroke-dashoffset 1s linear, stroke 0.3s' }}
                        />
                      </svg>
                      <div className='absolute inset-0 flex items-center justify-center font-barlow text-2xl font-black text-white'>
                        {done ? '✓' : remaining}
                      </div>
                    </div>
                    <div className='flex-1 flex flex-col gap-2'>
                      <p className='text-xs text-slate-400 font-bold uppercase tracking-widest'>
                        {done ? '¡Listo! Tocá el botón para ver' : MSGS[Math.floor(((DURACION - remaining) / DURACION) * (MSGS.length - 1))]}
                      </p>
                      <div className='w-full h-1.5 bg-white/5 rounded-full overflow-hidden'>
                        <div className='h-full bg-gradient-to-r from-red-600 to-blue-600 rounded-full origin-left transition-transform duration-1000 linear'
                          style={{ transform: `scaleX(${1 - (remaining / DURACION)})` }} />
                      </div>
                      <p className='text-[10px] text-slate-500 uppercase tracking-wider'>
                        {done ? 'Transmisión lista' : `Espera ${remaining}s para activar`}
                      </p>
                    </div>
                  </div>
                  
                  <div
                    className={`relative rounded-xl overflow-hidden bg-black aspect-video select-none border border-white/10 ${done ? 'cursor-pointer' : 'cursor-default'}`}
                    onClick={() => {
                      if (done) {
                        window.open('https://www.profitablecpmratenetwork.com/uj4jq7sxqb?key=e28e0a5ffc1f8cbc53e1375887ec3644', '_blank')
                        setShowPlayer(true)
                      }
                    }}
                  >
                    <img src='https://i.imgur.com/NwU54jR.jpeg' alt='Thumb' className='w-full h-full object-cover opacity-75' />
                    <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/35 hover:bg-black/50 transition-colors'>
                      <div className={`w-16 h-16 rounded-full flex items-center justify-center border-[3px] shadow-[0_0_40px_rgba(37,99,235,0.6)] transition-transform duration-200 ${done ? 'bg-blue-600/85 border-white/90 scale-100 hover:scale-110' : 'bg-slate-700/50 border-slate-500/50 scale-90 grayscale opacity-60'}`}>
                        <Play fill='currentColor' className='text-white w-7 h-7 ml-1' />
                      </div>
                      <div className='font-barlow text-sm font-extrabold tracking-[2px] uppercase text-white/85'>
                        {done ? 'Tocá para ver el partido' : 'Esperando tiempo...'}
                      </div>
                    </div>
                  </div>
                  
                  <button
                    onClick={() => {
                      window.open('https://www.profitablecpmratenetwork.com/uj4jq7sxqb?key=e28e0a5ffc1f8cbc53e1375887ec3644', '_blank')
                      setShowPlayer(true)
                    }}
                    disabled={!done}
                    className={`relative flex items-center justify-center gap-2 w-full py-4 rounded-xl font-barlow text-lg font-black tracking-[1px] uppercase transition-all duration-300 ${
                      done
                        ? 'bg-gradient-to-br from-blue-600 to-blue-800 text-white shadow-[0_6px_25px_rgba(37,99,235,0.3)] hover:scale-[1.02]'
                        : 'bg-slate-800/50 text-slate-600 cursor-not-allowed border border-white/5'
                    }`}>
                    <Play size={18} className='flex-shrink-0' fill={done ? 'currentColor' : 'none'} />
                    Ver transmisión en vivo
                  </button>
                </div>
              ) : (
                <div className='relative w-full rounded-xl overflow-hidden shadow-[0_0_30px_rgba(0,0,0,0.5)] aspect-video min-h-[250px] sm:min-h-[400px]'>
                  <iframe 
                    key={playerSrc}
                    src={playerSrc}
                    className='absolute inset-0 w-full h-full border-none bg-black'
                    allowFullScreen
                    scrolling='no'
                    referrerPolicy='no-referrer'
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {cargando && eventosLive.length === 0 ? (
          <div className='flex justify-center items-center py-20'>
            <div className='w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin' />
          </div>
        ) : eventosLive.length === 0 ? (
          <div className='text-center py-20 bg-white/5 rounded-2xl border border-white/10'>
            <p className='text-slate-400 text-lg'>No hay eventos en vivo en este momento.</p>
          </div>
        ) : (
          <div className='flex flex-col gap-6'>
            {eventosLive.map((evento, idx) => {
              const parseado = parsearTitulo(evento.title)
              const bandera = detectarBandera(evento.title)
              const opcionesStreaming = procesarEnlaces(evento.links, evento.title)
              const tieneEscudos = Boolean(evento.homeLogo && evento.awayLogo)
              const leftGlow = hexToRgba(evento.homeColor, 0.28, 'rgba(37, 99, 235, 0.22)')
              const rightGlow = hexToRgba(evento.awayColor, 0.28, 'rgba(220, 38, 38, 0.22)')
              const showScore = Boolean(tieneEscudos && evento.matchState !== 'pre' && evento.homeScore !== null && evento.awayScore !== null)

              return (
                <div key={idx} className='bg-[#0b1326] border border-white/10 rounded-2xl overflow-hidden shadow-xl'>
                  {tieneEscudos ? (
                    <div
                      className='p-5 flex flex-col gap-4 relative overflow-hidden'
                      style={{
                        backgroundImage: `linear-gradient(90deg, ${leftGlow} 0%, rgba(11, 19, 38, 0.92) 44%, rgba(11, 19, 38, 0.92) 56%, ${rightGlow} 100%)`,
                      }}
                    >
                      {/* Cabecera: Liga + Reloj + EN VIVO */}
                      <div className='flex items-center justify-between gap-3'>
                        <div className='flex items-center gap-2 min-w-0'>
                          <img
                            src={evento.leagueLogo || bandera}
                            alt={parseado.liga || 'Liga'}
                            className='w-5 h-5 object-contain flex-shrink-0'
                            loading='lazy'
                          />
                          <span className='text-[11px] text-slate-300 font-bold uppercase tracking-widest truncate'>
                            {parseado.liga || 'Fútbol'}
                          </span>
                        </div>
                        <div className='flex items-center gap-2 flex-shrink-0'>
                          {evento.matchDetail && (
                            <span className='text-red-400 font-barlow font-black text-sm tracking-wide'>
                              {evento.matchDetail}
                            </span>
                          )}
                          <span className='flex items-center gap-1.5 bg-red-600/20 border border-red-500/40 text-red-400 px-2.5 py-0.5 rounded-full text-[9px] font-bold tracking-widest uppercase'>
                            <span className='w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse' />
                            EN VIVO
                          </span>
                        </div>
                      </div>

                      {/* Escudos y Resultado */}
                      <div className='flex items-center justify-center gap-4 md:gap-6 w-full py-1'>
                        <div className='flex flex-col items-center gap-2 flex-1 min-w-0'>
                          <div className='w-14 h-14 relative flex-shrink-0'>
                            <img src={evento.homeLogo} alt={evento.homeTeam || 'Local'} className='object-contain w-full h-full drop-shadow-md' loading='lazy' />
                          </div>
                          <span className='font-barlow text-sm md:text-base font-bold text-center text-slate-100 leading-tight'>
                            {evento.homeTeam}
                          </span>
                        </div>

                        <div className='flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-black/35 border border-white/10 flex-shrink-0'>
                          {showScore ? (
                            <>
                              <span className='font-barlow text-3xl md:text-4xl font-black text-white'>{evento.homeScore}</span>
                              <span className='text-slate-500 font-black'>-</span>
                              <span className='font-barlow text-3xl md:text-4xl font-black text-white'>{evento.awayScore}</span>
                            </>
                          ) : (
                            <span className='font-barlow text-base font-black uppercase tracking-widest text-slate-300 px-1'>VS</span>
                          )}
                        </div>

                        <div className='flex flex-col items-center gap-2 flex-1 min-w-0'>
                          <div className='w-14 h-14 relative flex-shrink-0'>
                            <img src={evento.awayLogo} alt={evento.awayTeam || 'Visitante'} className='object-contain w-full h-full drop-shadow-md' loading='lazy' />
                          </div>
                          <span className='font-barlow text-sm md:text-base font-bold text-center text-slate-100 leading-tight'>
                            {evento.awayTeam}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Fallback por defecto idéntico al actual para otros deportes o ligas sin datos ESPN */
                    <div className='p-5 flex items-center gap-4 relative overflow-hidden'>
                      <div className='w-12 h-10 flex-shrink-0 relative'>
                        <img src={bandera} alt='Bandera' className='object-contain w-full h-full opacity-80' loading='lazy' />
                      </div>
                      <div className='flex-1'>
                        {parseado.liga && <div className='text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1'>{parseado.liga}</div>}
                        <div className='font-barlow text-lg font-black text-slate-200 uppercase tracking-wide'>{parseado.partido}</div>
                      </div>
                    </div>
                  )}

                  {/* Opciones de streaming */}
                  <div className='bg-[#060a14] border-t border-white/5 p-4'>
                    <div className='text-[10px] uppercase tracking-widest text-slate-500 font-bold mb-3 pl-1'>Opciones de Transmisión</div>
                    <div className='flex flex-wrap gap-2'>
                      {opcionesStreaming.map((op, opIdx) => (
                        <button
                          key={opIdx}
                          onClick={() => reproducir(op.urlDirecta, parseado.partido || parseado.liga)}
                          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-barlow text-sm font-extrabold uppercase tracking-wide transition-all ${
                            op.isHD2
                              ? 'bg-gradient-to-r from-emerald-600/10 to-emerald-700/10 border border-emerald-600/50 text-emerald-500 hover:bg-emerald-600/20 hover:scale-[1.02] shadow-[0_0_15px_rgba(5,150,105,0.15)]'
                              : op.isPremium
                                ? 'bg-gradient-to-r from-yellow-500/10 to-yellow-600/10 border border-yellow-500/50 text-yellow-500 hover:bg-yellow-500/20 hover:scale-[1.02] shadow-[0_0_15px_rgba(234,179,8,0.15)]'
                                : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10 hover:border-blue-500/50 hover:text-white'
                          }`}
                        >
                          {op.isPremium ? <Star size={14} fill='currentColor' /> : <Play size={14} />}
                          {op.nombre}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
