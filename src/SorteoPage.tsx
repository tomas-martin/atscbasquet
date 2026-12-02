import { useEffect, useState, useMemo, useRef, useCallback } from 'react'
import confetti from 'canvas-confetti'
import {
  Gift, Trophy, Sparkles, Dices, RotateCcw, Volume2, VolumeX,
  CheckCircle2, Maximize2, Minimize2, RefreshCw, SlidersHorizontal,
  ChevronLeft, ChevronRight, ArrowLeft, Users, Ticket, X, Trash2
} from 'lucide-react'
import { supabase } from './lib/supabase'
import { CATEGORIES } from './types'
import ClubLogo from './ClubLogo'
import {
  type OrderRow,
  type TicketRow,
  type PhysicalRaffleConfig,
  type RaffleParticipant,
  type RafflePrize,
  type WinnerRecord,
  buildTicketNumberMap,
  buildRaffleParticipants,
  loadLocalRaffleState,
  saveLocalRaffleState,
  fetchRemoteRaffleState,
  pushRemoteRaffleState,
  subscribeRaffleSync,
} from './lib/raffle'
import './sorteo.css'

interface SorteoPageProps {
  logoUrl?: string | null
  onBackToAdmin: () => void
  onBackToSite: () => void
}

export default function SorteoPage({ logoUrl, onBackToAdmin, onBackToSite }: SorteoPageProps) {
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [tickets, setTickets] = useState<TicketRow[]>([])
  const [loading, setLoading] = useState(true)

  const initialLocal = useMemo(() => loadLocalRaffleState(), [])
  const [prizes, setPrizes] = useState<RafflePrize[]>(initialLocal.prizes)
  const [physicalConfig, setPhysicalConfig] = useState<PhysicalRaffleConfig>(initialLocal.physicalConfig)
  const [winnersHistory, setWinnersHistory] = useState<WinnerRecord[]>(initialLocal.winnersHistory)

  // Premio activo seleccionado
  const [selectedPrizeId, setSelectedPrizeId] = useState<string>(() => {
    const firstPending = initialLocal.prizes.find(p => !p.winner)
    return firstPending?.id || initialLocal.prizes[0]?.id || ''
  })
  const [customPrizeName, setCustomPrizeName] = useState('')

  // Filtros multi-selección
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]) // [] = Todas
  const [includeCompanions, setIncludeCompanions] = useState(true)
  const [includePlayers, setIncludePlayers] = useState(false)
  const [includePhysical, setIncludePhysical] = useState(true)
  const [presenceFilter, setPresenceFilter] = useState<'checked_in_only' | 'all'>('checked_in_only')
  const [excludePreviousWinners, setExcludePreviousWinners] = useState(true)

  // UI & Efectos
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [showFiltersDrawer, setShowFiltersDrawer] = useState(false)
  const [showWinnersDrawer, setShowWinnersDrawer] = useState(false)

  // Animación del sorteo
  const [isRolling, setIsRolling] = useState(false)
  const [rollingNumber, setRollingNumber] = useState('???')
  const [rollingName, setRollingName] = useState('')
  const [rollingMeta, setRollingMeta] = useState('')
  const [currentWinner, setCurrentWinner] = useState<RaffleParticipant | null>(null)
  const [lastWinRecordId, setLastWinRecordId] = useState<string | null>(null)
  const rollTimeoutRef = useRef<number | null>(null)

  const selectedPrize = useMemo(
    () => prizes.find(p => p.id === selectedPrizeId) || null,
    [prizes, selectedPrizeId]
  )

  // Cargar datos de Supabase (tickets, orders y estado compartido del sorteo)
  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      if (supabase) {
        const [{ data: ordData }, { data: tktData }, remoteRaffle] = await Promise.all([
          supabase.from('orders').select('*').order('created_at', { ascending: false }),
          supabase.from('tickets').select('*').order('created_at', { ascending: true }),
          fetchRemoteRaffleState(),
        ])

        if (ordData) setOrders(ordData)
        if (tktData) setTickets(tktData)

        if (remoteRaffle) {
          if (remoteRaffle.prizes && remoteRaffle.prizes.length > 0) {
            setPrizes(remoteRaffle.prizes)
            saveLocalRaffleState({ prizes: remoteRaffle.prizes })
          }
          if (remoteRaffle.physicalConfig) {
            setPhysicalConfig(remoteRaffle.physicalConfig)
            saveLocalRaffleState({ physicalConfig: remoteRaffle.physicalConfig })
          }
          if (remoteRaffle.winnersHistory && remoteRaffle.winnersHistory.length > 0) {
            setWinnersHistory(remoteRaffle.winnersHistory)
            saveLocalRaffleState({ winnersHistory: remoteRaffle.winnersHistory })
          }
        }
      }
    } catch (err) {
      console.error('Error cargando datos del sorteo:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Sincronización instantánea entre pestañas (/admin <-> /sorteo)
  useEffect(() => {
    return subscribeRaffleSync(partial => {
      if (partial.prizes !== undefined) setPrizes(partial.prizes)
      if (partial.physicalConfig !== undefined) setPhysicalConfig(partial.physicalConfig)
      if (partial.winnersHistory !== undefined) setWinnersHistory(partial.winnersHistory)
    })
  }, [])

  // Si se selecciona un premio que tenía categorías/roles preconfigurados, aplicarlos
  useEffect(() => {
    if (!selectedPrize) return
    if (selectedPrize.categories && selectedPrize.categories.length > 0) {
      setSelectedCategories(selectedPrize.categories)
    }
    if (selectedPrize.roles && selectedPrize.roles.length > 0) {
      setIncludeCompanions(selectedPrize.roles.includes('acompanante'))
      setIncludePlayers(selectedPrize.roles.includes('jugador'))
      setIncludePhysical(selectedPrize.roles.includes('fisica'))
    }
  }, [selectedPrizeId])

  // Ajustar premio seleccionado si la lista cambia
  useEffect(() => {
    if (prizes.length > 0 && !prizes.some(p => p.id === selectedPrizeId)) {
      const pending = prizes.find(p => !p.winner)
      setSelectedPrizeId(pending?.id || prizes[0].id)
    }
  }, [prizes, selectedPrizeId])

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch { /* ignore */ }
  }

  // Construcción unificada de participantes
  const ticketNumberMap = useMemo(() => buildTicketNumberMap(tickets), [tickets])
  const allParticipants = useMemo(
    () => buildRaffleParticipants(tickets, orders, ticketNumberMap, physicalConfig),
    [tickets, orders, ticketNumberMap, physicalConfig]
  )

  // Conteo por categoría para los chips
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allParticipants.length }
    for (const cat of CATEGORIES) counts[cat] = 0
    counts['Sin Categoría'] = 0

    allParticipants.forEach(p => {
      if (p.isPhysical) return
      const key = p.category || 'Sin Categoría'
      counts[key] = (counts[key] || 0) + 1
    })
    return counts
  }, [allParticipants])

  // Participantes filtrados elegibles para el bombo actual
  const eligibleParticipants = useMemo(() => {
    return allParticipants.filter(p => {
      // 1. Excluir ganadores previos
      if (excludePreviousWinners && winnersHistory.some(w => w.participant.ticket.id === p.ticket.id)) {
        return false
      }

      // 2. Filtro de origen / rol
      if (p.isPhysical) {
        if (!includePhysical) return false
      } else if (p.role === 'jugador') {
        if (!includePlayers) return false
      } else {
        if (!includeCompanions) return false
      }

      // 3. Presencia en puerta (las físicas siempre cuentan como presentes)
      if (presenceFilter === 'checked_in_only' && !p.isPhysical && !p.isCheckedIn) {
        return false
      }

      // 4. Multi-selección de categorías (si selectedCategories está vacío = Todas)
      if (selectedCategories.length > 0 && !p.isPhysical) {
        const cat = p.category || 'Sin Categoría'
        if (!selectedCategories.includes(cat)) return false
      }

      return true
    })
  }, [
    allParticipants,
    excludePreviousWinners,
    winnersHistory,
    includePhysical,
    includePlayers,
    includeCompanions,
    presenceFilter,
    selectedCategories,
  ])

  const toggleCategory = (cat: string) => {
    setSelectedCategories(prev =>
      prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
    )
  }

  // Sonidos Web Audio
  const playTickSound = useCallback(() => {
    if (!soundEnabled) return
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(700 + Math.random() * 280, ctx.currentTime)
      gain.gain.setValueAtTime(0.08, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + 0.05)
    } catch { /* ignore */ }
  }, [soundEnabled])

  const playFanfareSound = useCallback(() => {
    if (!soundEnabled) return
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const now = ctx.currentTime
      const notes = [523.25, 659.25, 783.99, 1046.5]
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, now + idx * 0.1)
        gain.gain.setValueAtTime(0, now + idx * 0.1)
        gain.gain.linearRampToValueAtTime(0.2, now + idx * 0.1 + 0.04)
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.9)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now + idx * 0.1)
        osc.stop(now + idx * 0.1 + 0.95)
      })
    } catch { /* ignore */ }
  }, [soundEnabled])

  const triggerConfetti = () => {
    try {
      confetti({
        particleCount: 120,
        spread: 95,
        origin: { y: 0.55 },
        colors: ['#d92736', '#133968', '#fbbf24', '#00d2b4', '#ffffff'],
      })
      setTimeout(() => {
        confetti({
          particleCount: 70,
          angle: 60,
          spread: 65,
          origin: { x: 0.1, y: 0.65 },
          colors: ['#d92736', '#fbbf24', '#00d2b4', '#ffffff'],
        })
        confetti({
          particleCount: 70,
          angle: 120,
          spread: 65,
          origin: { x: 0.9, y: 0.65 },
          colors: ['#d92736', '#fbbf24', '#00d2b4', '#ffffff'],
        })
      }, 280)
    } catch { /* ignore */ }
  }

  const persistRaffleUpdate = (nextPrizes: RafflePrize[], nextHistory: WinnerRecord[]) => {
    setPrizes(nextPrizes)
    setWinnersHistory(nextHistory)
    saveLocalRaffleState({ prizes: nextPrizes, winnersHistory: nextHistory })
    pushRemoteRaffleState({ prizes: nextPrizes, winnersHistory: nextHistory })
  }

  // Ejecutar sorteo con desaceleración dramática
  const startDraw = () => {
    if (isRolling || eligibleParticipants.length === 0) return

    setCurrentWinner(null)
    setLastWinRecordId(null)
    setIsRolling(true)
    setShowFiltersDrawer(false)

    const winnerIndex = Math.floor(Math.random() * eligibleParticipants.length)
    const winner = eligibleParticipants[winnerIndex]

    const totalSteps = 34
    let step = 0

    const runStep = () => {
      step++
      if (step < totalSteps) {
        const rand = eligibleParticipants[Math.floor(Math.random() * eligibleParticipants.length)]
        setRollingNumber(rand.role === 'jugador' ? '🏀 JUGADOR' : rand.ticketNumber)
        setRollingName(rand.displayName || rand.ticket.attendee_name)
        setRollingMeta(rand.isPhysical ? 'Talonario Físico' : (rand.category || 'General'))
        playTickSound()

        // Desaceleración exponencial en los últimos pasos
        const progress = step / totalSteps
        const delay = 45 + Math.pow(progress, 2.6) * 280
        rollTimeoutRef.current = window.setTimeout(runStep, delay)
      } else {
        // ¡Ganador revelado!
        setIsRolling(false)
        setCurrentWinner(winner)
        setRollingNumber(winner.role === 'jugador' ? '🏀 JUGADOR' : winner.ticketNumber)
        setRollingName(winner.displayName || winner.ticket.attendee_name)
        setRollingMeta(winner.isPhysical ? 'Talonario Físico' : (winner.category || 'General'))

        playFanfareSound()
        triggerConfetti()

        const activePrizeTitle =
          selectedPrize?.title ||
          customPrizeName.trim() ||
          `Premio #${winnersHistory.length + 1}`

        const catLabel = selectedCategories.length === 0
          ? 'Todas las categorías'
          : selectedCategories.join(' + ')

        const newRecord: WinnerRecord = {
          id: `win-${Date.now()}`,
          timestamp: Date.now(),
          prizeName: activePrizeTitle,
          prizeId: selectedPrize?.id,
          participant: winner,
          categoryName: catLabel,
        }

        const nextHistory = [newRecord, ...winnersHistory]
        const nextPrizes = selectedPrize
          ? prizes.map(p =>
              p.id === selectedPrize.id
                ? {
                    ...p,
                    winner: {
                      ticketId: winner.ticket.id,
                      ticketNumber: winner.ticketNumber,
                      attendeeName: winner.displayName || winner.ticket.attendee_name,
                      category: winner.category || 'General',
                      role: winner.role || 'acompanante',
                      isPhysical: winner.isPhysical,
                      timestamp: Date.now(),
                    },
                  }
                : p
            )
          : prizes

        setLastWinRecordId(newRecord.id)
        persistRaffleUpdate(nextPrizes, nextHistory)
      }
    }

    runStep()
  }

  useEffect(() => {
    return () => {
      if (rollTimeoutRef.current) clearTimeout(rollTimeoutRef.current)
    }
  }, [])

  // Anular último ganador (si no estaba presente) y liberar premio
  const handleVoidCurrentWinner = () => {
    if (!lastWinRecordId) return
    const nextHistory = winnersHistory.filter(w => w.id !== lastWinRecordId)
    const nextPrizes = selectedPrize
      ? prizes.map(p => (p.id === selectedPrize.id ? { ...p, winner: null } : p))
      : prizes

    persistRaffleUpdate(nextPrizes, nextHistory)
    setCurrentWinner(null)
    setLastWinRecordId(null)
    setRollingNumber('???')
    setRollingName('')
  }

  // Pasar al siguiente premio pendiente
  const handleNextPrize = () => {
    setCurrentWinner(null)
    setLastWinRecordId(null)
    setRollingNumber('???')
    setRollingName('')

    if (prizes.length === 0) return
    const currentIdx = prizes.findIndex(p => p.id === selectedPrizeId)
    const nextPending = prizes.find((p, i) => i > currentIdx && !p.winner) || prizes.find(p => !p.winner)
    if (nextPending) {
      setSelectedPrizeId(nextPending.id)
    } else if (currentIdx >= 0 && currentIdx + 1 < prizes.length) {
      setSelectedPrizeId(prizes[currentIdx + 1].id)
    }
  }

  const handleCyclePrize = (dir: -1 | 1) => {
    if (prizes.length === 0 || isRolling) return
    const idx = prizes.findIndex(p => p.id === selectedPrizeId)
    const nextIdx = (idx + dir + prizes.length) % prizes.length
    setSelectedPrizeId(prizes[nextIdx].id)
    setCurrentWinner(null)
    setRollingNumber('???')
    setRollingName('')
  }

  const handleClearWinners = () => {
    if (!window.confirm('¿Limpiar todo el historial de ganadores de la pantalla?')) return
    const nextPrizes = prizes.map(p => ({ ...p, winner: null }))
    persistRaffleUpdate(nextPrizes, [])
    setCurrentWinner(null)
    setLastWinRecordId(null)
  }

  // Etiqueta resumen de roles activos
  const activeRolesLabel = useMemo(() => {
    const parts: string[] = []
    if (includeCompanions) parts.push('🎟️ Acompañantes')
    if (includePlayers) parts.push('🏀 Jugadoras/Profes')
    if (includePhysical) parts.push('🎫 Talonario Físico')
    return parts.length > 0 ? parts.join(' + ') : 'Ninguno seleccionado'
  }, [includeCompanions, includePlayers, includePhysical])

  const activeCategoriesLabel = useMemo(() => {
    if (selectedCategories.length === 0) return '🌐 Todas las Categorías'
    if (selectedCategories.length <= 3) return selectedCategories.join(' + ')
    return `${selectedCategories.slice(0, 2).join(' + ')} (+${selectedCategories.length - 2})`
  }, [selectedCategories])

  return (
    <div className="projector-shell">
      {/* Fondo decorativo con luces de estadio */}
      <div className="projector-ambient-glow" aria-hidden="true" />

      {/* ── Barra Superior Discreta ── */}
      <header className="projector-topbar">
        <div className="projector-brand" onClick={onBackToSite} title="Ir a la web principal">
          <ClubLogo url={logoUrl} size="sm" />
          <div className="projector-brand-text">
            <strong>ANDES TALLERES SPORT CLUB</strong>
            <span>GRAN SORTEO · BÁSQUET FEMENINO 2026</span>
          </div>
        </div>

        <div className="projector-controls">
          <button
            type="button"
            className={`proj-ctrl-btn ${showFiltersDrawer ? 'active' : ''}`}
            onClick={() => {
              setShowFiltersDrawer(v => !v)
              setShowWinnersDrawer(false)
            }}
            disabled={isRolling}
          >
            <SlidersHorizontal size={16} />
            <span>Bombo y Filtros</span>
            <span className="proj-badge-count">{eligibleParticipants.length}</span>
          </button>

          <button
            type="button"
            className={`proj-ctrl-btn ${showWinnersDrawer ? 'active' : ''}`}
            onClick={() => {
              setShowWinnersDrawer(v => !v)
              setShowFiltersDrawer(false)
            }}
          >
            <Trophy size={16} />
            <span>Ganadores</span>
            {winnersHistory.length > 0 && (
              <span className="proj-badge-gold">{winnersHistory.length}</span>
            )}
          </button>

          <button
            type="button"
            className={`proj-ctrl-btn icon-only ${soundEnabled ? 'sound-active' : ''}`}
            onClick={() => setSoundEnabled(s => !s)}
            title={soundEnabled ? 'Silenciar sonidos' : 'Activar sonidos'}
          >
            {soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>

          <button
            type="button"
            className="proj-ctrl-btn icon-only"
            onClick={loadData}
            title="Sincronizar entradas y premios"
            disabled={loading || isRolling}
          >
            <RefreshCw size={17} className={loading ? 'spinner' : ''} />
          </button>

          <button
            type="button"
            className="proj-ctrl-btn icon-only"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa para proyector'}
          >
            {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>

          <button
            type="button"
            className="proj-ctrl-btn subtle"
            onClick={onBackToAdmin}
            title="Volver al Panel de Administración"
          >
            <ArrowLeft size={15} />
            <span>Admin</span>
          </button>
        </div>
      </header>

      {/* ── Escenario Principal de Proyección ── */}
      <main className="projector-main">
        {/* Panel de Premio en Juego (Izquierda en desktop/proyector, arriba en mobile) */}
        <section className="projector-prize-col">
          {prizes.length > 0 && selectedPrize ? (
            <div className="projector-prize-card">
              <div className="prize-card-top">
                <span className="prize-pill-tag">
                  <Gift size={14} /> PREMIO EN JUEGO
                </span>
                <div className="prize-nav-arrows">
                  <button
                    type="button"
                    onClick={() => handleCyclePrize(-1)}
                    disabled={isRolling || prizes.length <= 1}
                    title="Premio anterior"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <span>
                    {prizes.findIndex(p => p.id === selectedPrize.id) + 1} / {prizes.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCyclePrize(1)}
                    disabled={isRolling || prizes.length <= 1}
                    title="Siguiente premio"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>

              <div className="prize-visual-frame">
                {selectedPrize.imageUrl ? (
                  <img src={selectedPrize.imageUrl} alt={selectedPrize.title} />
                ) : (
                  <div className="prize-placeholder-art">
                    <Gift size={72} strokeWidth={1.5} />
                  </div>
                )}
                {selectedPrize.winner && (
                  <div className="prize-already-won-ribbon">
                    🏆 YA SORTEADO · {selectedPrize.winner.attendeeName}
                  </div>
                )}
              </div>

              <div className="prize-info-body">
                <h2>{selectedPrize.title}</h2>
                {selectedPrize.sponsor && (
                  <p className="prize-sponsor-text">{selectedPrize.sponsor}</p>
                )}
              </div>

              {/* Mini selector rápido de premios */}
              <div className="prize-dots-strip">
                {prizes.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={isRolling}
                    onClick={() => {
                      setSelectedPrizeId(p.id)
                      setCurrentWinner(null)
                      setRollingNumber('???')
                      setRollingName('')
                    }}
                    className={`prize-dot-pill ${p.id === selectedPrize.id ? 'active' : ''} ${p.winner ? 'won' : ''}`}
                    title={p.title}
                  >
                    {p.winner ? '✓' : idx + 1}. {p.title.slice(0, 16)}{p.title.length > 16 ? '…' : ''}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="projector-prize-card empty-prize-card">
              <div className="prize-card-top">
                <span className="prize-pill-tag">
                  <Sparkles size={14} /> SORTEO EN VIVO
                </span>
              </div>
              <div className="prize-visual-frame">
                <div className="prize-placeholder-art">
                  <Trophy size={76} strokeWidth={1.4} />
                </div>
              </div>
              <div className="prize-info-body">
                <input
                  type="text"
                  className="projector-quick-prize-input"
                  placeholder="Escribí el premio en juego (opcional)..."
                  value={customPrizeName}
                  onChange={e => setCustomPrizeName(e.target.value)}
                  disabled={isRolling}
                />
                <p className="prize-sponsor-text" style={{ marginTop: '8px' }}>
                  Podés cargar los premios con foto desde el Panel Admin → Sorteo.
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Columna Central/Derecha: El Bombo y Revelación de Ganador */}
        <section className="projector-stage-col">
          {/* Chips de filtros activos visibles en pantalla */}
          <div className="projector-active-filters">
            <button
              type="button"
              className="active-filter-chip cat"
              onClick={() => setShowFiltersDrawer(true)}
              disabled={isRolling}
              title="Clic para cambiar categorías"
            >
              🏷️ {activeCategoriesLabel}
            </button>
            <button
              type="button"
              className="active-filter-chip role"
              onClick={() => setShowFiltersDrawer(true)}
              disabled={isRolling}
              title="Clic para cambiar participantes"
            >
              {activeRolesLabel}
            </button>
            <span className="active-filter-chip pool">
              🎰 <strong>{eligibleParticipants.length}</strong> en el bombo
            </span>
          </div>

          {/* Caja Gigante del Bombo / Ganador */}
          <div
            className={`projector-drum-box ${isRolling ? 'rolling' : ''} ${
              currentWinner && !isRolling ? 'has-winner' : ''
            }`}
          >
            <div className="drum-status-tag">
              {isRolling ? (
                <span>⚡ MEZCLANDO EL BOMBO EN VIVO...</span>
              ) : currentWinner ? (
                <span>🏆 ¡TENEMOS GANADOR{currentWinner.role === 'jugador' ? 'A' : ''}!</span>
              ) : (
                <span>LISTO PARA SORTEAR</span>
              )}
            </div>

            <div
              className={`drum-big-number ${
                (isRolling ? rollingNumber : currentWinner?.role === 'jugador' ? '🏀 JUGADORA' : `#${rollingNumber}`).includes('🏀')
                  ? 'is-player'
                  : ''
              }`}
            >
              {isRolling
                ? rollingNumber.startsWith('🏀')
                  ? rollingNumber
                  : `#${rollingNumber}`
                : currentWinner
                  ? currentWinner.role === 'jugador'
                    ? '🏀 JUGADORA / PROFE'
                    : `#${currentWinner.ticketNumber}`
                  : '#???'}
            </div>

            <div className="drum-big-name">
              {isRolling ? (
                <>
                  <span className="rolling-attendee-name">{rollingName}</span>
                  <span className="rolling-attendee-meta">{rollingMeta}</span>
                </>
              ) : currentWinner ? (
                <>
                  <span className="winner-attendee-name">
                    {currentWinner.displayName || currentWinner.ticket.attendee_name}
                  </span>
                  <div className="winner-meta-pills">
                    <span className="winner-cat-badge">
                      {currentWinner.isPhysical
                        ? '🎫 Talonario Físico'
                        : currentWinner.role === 'jugador'
                          ? `🏀 Jugadora/Profe · ${currentWinner.category || 'Club'}`
                          : `🎟️ Acompañante · ${currentWinner.category || 'General'}`}
                    </span>
                    {!currentWinner.isPhysical && (
                      <span className={`winner-presence-badge ${currentWinner.isCheckedIn ? 'present' : 'absent'}`}>
                        {currentWinner.isCheckedIn ? '✅ Presente en la cena' : '⚠️ Sin check-in aún'}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <span className="drum-idle-hint">
                  {eligibleParticipants.length > 0
                    ? `Presioná "Sortear" para elegir entre ${eligibleParticipants.length} participantes`
                    : 'No hay participantes con los filtros actuales. Abrí "Bombo y Filtros".'}
                </span>
              )}
            </div>
          </div>

          {/* Botonera Principal de Acción */}
          <div className="projector-actions-row">
            {!currentWinner || isRolling ? (
              <button
                type="button"
                className="btn-projector-draw"
                onClick={startDraw}
                disabled={isRolling || eligibleParticipants.length === 0}
              >
                {isRolling ? (
                  <>
                    <RefreshCw size={26} className="spinner" /> SORTEANDO...
                  </>
                ) : (
                  <>
                    <Dices size={28} /> ¡SORTEAR GANADOR!
                  </>
                )}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-projector-draw"
                  onClick={handleNextPrize}
                  disabled={prizes.length === 0 && eligibleParticipants.length === 0}
                >
                  {prizes.some(p => !p.winner) ? (
                    <>
                      <Gift size={24} /> Siguiente Premio
                    </>
                  ) : (
                    <>
                      <RotateCcw size={24} /> Nuevo Sorteo
                    </>
                  )}
                </button>

                <button
                  type="button"
                  className="btn-projector-secondary"
                  onClick={startDraw}
                  disabled={eligibleParticipants.length === 0}
                >
                  <Dices size={20} /> Sortear Otro
                </button>

                <button
                  type="button"
                  className="btn-projector-danger"
                  onClick={handleVoidCurrentWinner}
                  title="Si el ganador no está presente, anular y liberar el premio"
                >
                  <RotateCcw size={18} /> Anular (No está)
                </button>
              </>
            )}
          </div>
        </section>
      </main>

      {/* ── Drawer Lateral: Configuración de Bombo y Filtros Multi-Categoría ── */}
      {showFiltersDrawer && (
        <div className="projector-drawer-backdrop" onClick={() => setShowFiltersDrawer(false)}>
          <aside className="projector-drawer" onClick={e => e.stopPropagation()}>
            <div className="drawer-header">
              <h3><SlidersHorizontal size={18} /> Configurar Bombo del Sorteo</h3>
              <button type="button" onClick={() => setShowFiltersDrawer(false)}><X size={20} /></button>
            </div>

            <div className="drawer-body">
              {/* 1. Roles / Quiénes participan */}
              <div className="drawer-group">
                <label className="drawer-label">
                  <Users size={14} color="#00d2b4" /> ¿Quiénes participan en este sorteo?
                </label>
                <p className="drawer-hint">Podés combinar jugadoras, acompañantes y talonario físico.</p>

                <div className="drawer-toggle-grid">
                  <button
                    type="button"
                    className={`drawer-toggle-card ${includeCompanions ? 'on' : ''}`}
                    onClick={() => setIncludeCompanions(v => !v)}
                  >
                    <span>🎟️ Acompañantes (Web)</span>
                    <small>{allParticipants.filter(p => !p.isPhysical && p.role === 'acompanante').length} entradas</small>
                  </button>

                  <button
                    type="button"
                    className={`drawer-toggle-card teal ${includePlayers ? 'on' : ''}`}
                    onClick={() => setIncludePlayers(v => !v)}
                  >
                    <span>🏀 Jugadoras y Profes</span>
                    <small>{allParticipants.filter(p => !p.isPhysical && p.role === 'jugador').length} personas</small>
                  </button>

                  <button
                    type="button"
                    className={`drawer-toggle-card gold ${includePhysical ? 'on' : ''}`}
                    onClick={() => setIncludePhysical(v => !v)}
                  >
                    <span>🎫 Talonario Físico</span>
                    <small>{physicalConfig.soldCount} boletos</small>
                  </button>
                </div>

                <div className="drawer-presets-row">
                  <button
                    type="button"
                    onClick={() => {
                      setIncludeCompanions(true)
                      setIncludePlayers(false)
                      setIncludePhysical(true)
                    }}
                  >
                    Solo Acompañantes + Físico
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIncludeCompanions(false)
                      setIncludePlayers(true)
                      setIncludePhysical(false)
                    }}
                  >
                    Solo Jugadoras
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIncludeCompanions(true)
                      setIncludePlayers(true)
                      setIncludePhysical(true)
                    }}
                  >
                    Todos juntos
                  </button>
                </div>
              </div>

              {/* 2. Multi-selección de Categorías */}
              <div className="drawer-group">
                <label className="drawer-label">
                  <Trophy size={14} color="#fbbf24" /> Categorías (podés elegir una o varias)
                </label>
                <div className="drawer-cats-wrap">
                  <button
                    type="button"
                    className={`drawer-cat-chip ${selectedCategories.length === 0 ? 'on' : ''}`}
                    onClick={() => setSelectedCategories([])}
                  >
                    🌐 Todas ({categoryCounts.all})
                  </button>

                  {CATEGORIES.map(cat => {
                    const count = categoryCounts[cat] || 0
                    const active = selectedCategories.includes(cat)
                    return (
                      <button
                        key={cat}
                        type="button"
                        className={`drawer-cat-chip ${active ? 'on' : ''}`}
                        onClick={() => toggleCategory(cat)}
                      >
                        {cat} <span>({count})</span>
                      </button>
                    )
                  })}

                  {(categoryCounts['Sin Categoría'] || 0) > 0 && (
                    <button
                      type="button"
                      className={`drawer-cat-chip ${selectedCategories.includes('Sin Categoría') ? 'on' : ''}`}
                      onClick={() => toggleCategory('Sin Categoría')}
                    >
                      Sin Categoría <span>({categoryCounts['Sin Categoría']})</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 3. Presencia y Ganadores previos */}
              <div className="drawer-group">
                <label className="drawer-label">
                  <Ticket size={14} color="#38bdf8" /> Control de Asistencia
                </label>
                <div className="drawer-presence-row">
                  <button
                    type="button"
                    className={presenceFilter === 'checked_in_only' ? 'on' : ''}
                    onClick={() => setPresenceFilter('checked_in_only')}
                  >
                    <CheckCircle2 size={14} /> Solo Presentes (Check-in)
                  </button>
                  <button
                    type="button"
                    className={presenceFilter === 'all' ? 'on' : ''}
                    onClick={() => setPresenceFilter('all')}
                  >
                    Todos los Inscriptos
                  </button>
                </div>

                <label className="drawer-checkbox">
                  <input
                    type="checkbox"
                    checked={excludePreviousWinners}
                    onChange={e => setExcludePreviousWinners(e.target.checked)}
                  />
                  Excluir personas que ya ganaron hoy ({winnersHistory.length})
                </label>
              </div>
            </div>

            <div className="drawer-footer">
              <div>
                Participantes habilitados: <strong style={{ color: '#00d2b4', fontSize: '18px' }}>{eligibleParticipants.length}</strong>
              </div>
              <button type="button" className="btn-drawer-apply" onClick={() => setShowFiltersDrawer(false)}>
                Listo, volver al sorteo
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ── Drawer Lateral: Historial de Ganadores ── */}
      {showWinnersDrawer && (
        <div className="projector-drawer-backdrop" onClick={() => setShowWinnersDrawer(false)}>
          <aside className="projector-drawer" onClick={e => e.stopPropagation()}>
            <div className="drawer-header">
              <h3><Trophy size={18} color="#fbbf24" /> Ganadores de la Noche ({winnersHistory.length})</h3>
              <button type="button" onClick={() => setShowWinnersDrawer(false)}><X size={20} /></button>
            </div>

            <div className="drawer-body">
              {winnersHistory.length === 0 ? (
                <div className="drawer-empty">
                  Todavía no se sortearon premios en esta sesión.
                </div>
              ) : (
                <div className="winners-list">
                  {winnersHistory.map(rec => (
                    <div key={rec.id} className="winner-history-row">
                      <div className="wh-num">
                        {rec.participant.role === 'jugador' ? '🏀' : `#${rec.participant.ticketNumber}`}
                      </div>
                      <div className="wh-info">
                        <strong>{rec.participant.displayName || rec.participant.ticket.attendee_name}</strong>
                        <span>🎁 {rec.prizeName}</span>
                        <small>
                          {rec.participant.isPhysical ? 'Talonario Físico' : rec.participant.category} ·{' '}
                          {new Date(rec.timestamp).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {winnersHistory.length > 0 && (
              <div className="drawer-footer">
                <button type="button" className="btn-drawer-danger" onClick={handleClearWinners}>
                  <Trash2 size={14} /> Reiniciar Historial
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
