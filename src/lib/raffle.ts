import { CATEGORIES } from '../types'
import { supabase } from './supabase'

export interface OrderRow {
  id: string
  buyer_full_name: string
  buyer_dni: string
  buyer_email: string
  buyer_phone: string
  quantity: number
  total_ars: number
  payment_method: string
  status: string
  transfer_reference?: string
  dinner_branch?: string
  created_at: string
}

export interface TicketRow {
  id: string
  order_id: string
  attendee_name: string
  qr_token: string
  status: string // 'valid' | 'used' | 'cancelled'
  dinner_branch?: string
  checked_in_at?: string
  created_at: string
  ticket_number?: number | null
}

export interface PhysicalRaffleConfig {
  startNumber: number
  endNumber: number
  soldCount: number
}

export interface RaffleParticipant {
  ticket: TicketRow
  ticketNumber: string
  order?: OrderRow
  isCheckedIn: boolean
  isPhysical?: boolean
  role?: 'jugador' | 'acompanante' | 'menor'
  category?: string
  displayName?: string
}

export interface RafflePrizeWinner {
  ticketId: string
  ticketNumber: string
  attendeeName: string
  category: string
  role: 'jugador' | 'acompanante' | 'menor'
  isPhysical?: boolean
  timestamp: number
}

export interface RafflePrize {
  id: string
  title: string
  sponsor?: string
  imageUrl?: string
  /** Categorías habilitadas por defecto para este premio (vacío = Todas) */
  categories?: string[]
  /** Roles habilitados por defecto para este premio */
  roles?: Array<'acompanante' | 'jugador' | 'fisica'>
  winner?: RafflePrizeWinner | null
  createdAt: number
}

export interface WinnerRecord {
  id: string
  timestamp: number
  prizeName: string
  prizeId?: string
  participant: RaffleParticipant
  categoryName?: string
}

export interface RaffleStateData {
  prizes: RafflePrize[]
  physicalConfig: PhysicalRaffleConfig
  winnersHistory: WinnerRecord[]
}

const LS_PRIZES_KEY = 'atsc_raffle_prizes_v1'
const LS_PHYSICAL_KEY = 'atsc_physical_raffle_v1'
const LS_WINNERS_KEY = 'atsc_raffle_winners_v1'
const SYNC_CHANNEL_NAME = 'atsc_raffle_sync_v1'

export const DEFAULT_PHYSICAL_CONFIG: PhysicalRaffleConfig = {
  startNumber: 1000,
  endNumber: 1100,
  soldCount: 0,
}

export function isPlayerTicket(ticket: { attendee_name?: string; ticket_number?: number | null }): boolean {
  return (
    ticket.ticket_number == null ||
    ticket.ticket_number <= 0 ||
    /jugador|profe|profesor/i.test(ticket.attendee_name || '') ||
    /menor/i.test(ticket.attendee_name || '')
  )
}

export function parseTicketInfo(ticket: { attendee_name?: string; ticket_number?: number | null }) {
  const raw = (ticket.attendee_name || '').trim()

  let role: 'jugador' | 'acompanante' | 'menor' = 'acompanante'
  if (/menor/i.test(raw)) {
    role = 'menor'
  } else if (/jugador|profe|profesor/i.test(raw) || ticket.ticket_number === 0 || ticket.ticket_number == null) {
    role = 'jugador'
  }

  let category = 'Sin Categoría'
  for (const cat of CATEGORIES) {
    const reg = new RegExp(`(^|\\(|·|\\s)${cat}(\\)|\\s|$)`, 'i')
    if (reg.test(raw)) {
      category = cat
      break
    }
  }

  let cleanName = raw.replace(/\s*\([^)]*\)\s*$/, '').trim()
  if (!cleanName) cleanName = raw || 'Sin nombre'

  return { role, category, cleanName }
}

export function buildTicketNumberMap(tickets: TicketRow[]): Map<string, string> {
  const companionTickets = tickets.filter(t => !isPlayerTicket(t))
  const sorted = [...companionTickets].sort((a, b) => {
    if (a.ticket_number && b.ticket_number && a.ticket_number !== b.ticket_number) {
      return a.ticket_number - b.ticket_number
    }
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  })

  const map = new Map<string, string>()
  sorted.forEach((t, index) => {
    const num = t.ticket_number && t.ticket_number > 0 ? t.ticket_number : index + 1
    map.set(t.id, String(num).padStart(3, '0'))
  })
  return map
}

export function getTicketDisplayNumber(
  ticket: { id: string; attendee_name?: string; ticket_number?: number | null },
  ticketNumberMap: Map<string, string>,
  fallbackIndex?: number
): string | null {
  if (isPlayerTicket(ticket)) {
    return null
  }
  if (ticket.ticket_number && ticket.ticket_number > 0) {
    return String(ticket.ticket_number).padStart(3, '0')
  }
  const mapped = ticketNumberMap.get(ticket.id)
  if (mapped) return mapped
  if (fallbackIndex !== undefined) {
    return String(fallbackIndex + 1).padStart(3, '0')
  }
  return null
}

export function buildRaffleParticipants(
  tickets: TicketRow[],
  orders: OrderRow[],
  ticketNumberMap: Map<string, string>,
  physicalConfig: PhysicalRaffleConfig
): RaffleParticipant[] {
  const validOnlineTickets = tickets.filter(t => t.status !== 'cancelled')
  const onlineList: RaffleParticipant[] = []

  validOnlineTickets.forEach(ticket => {
    const parsed = parseTicketInfo(ticket)
    if (parsed.role === 'menor') return

    const isPlayer = parsed.role === 'jugador'
    const ticketNumber = isPlayer ? 'JUGADOR' : (getTicketDisplayNumber(ticket, ticketNumberMap) || '---')
    const order = orders.find(o => o.id === ticket.order_id)
    const isCheckedIn = ticket.status === 'used' || !!ticket.checked_in_at

    onlineList.push({
      ticket,
      ticketNumber,
      order,
      isCheckedIn,
      isPhysical: false,
      role: parsed.role,
      category: parsed.category,
      displayName: parsed.cleanName,
    })
  })

  const physicalList: RaffleParticipant[] = []
  const totalPhysicalToInclude = Math.min(
    Math.max(0, physicalConfig.soldCount),
    Math.max(0, physicalConfig.endNumber - physicalConfig.startNumber + 1)
  )

  for (let i = 0; i < totalPhysicalToInclude; i++) {
    const num = physicalConfig.startNumber + i
    const numStr = String(num)
    physicalList.push({
      ticket: {
        id: `physical-${num}`,
        ticket_number: num,
        attendee_name: `Talonario Físico N° ${numStr}`,
        qr_token: `physical-${num}`,
        status: 'used',
        created_at: new Date().toISOString(),
        order_id: 'fisica',
      },
      ticketNumber: numStr,
      order: undefined,
      isCheckedIn: true,
      isPhysical: true,
      role: 'acompanante',
      category: 'Talonario Físico',
      displayName: `Talonario Físico N° ${numStr}`,
    })
  }

  return [...onlineList, ...physicalList]
}

export function loadLocalRaffleState(): RaffleStateData {
  let prizes: RafflePrize[] = []
  let physicalConfig: PhysicalRaffleConfig = { ...DEFAULT_PHYSICAL_CONFIG }
  let winnersHistory: WinnerRecord[] = []

  try {
    const p = localStorage.getItem(LS_PRIZES_KEY)
    if (p) prizes = JSON.parse(p)
  } catch { /* ignore */ }

  try {
    const ph = localStorage.getItem(LS_PHYSICAL_KEY)
    if (ph) physicalConfig = { ...DEFAULT_PHYSICAL_CONFIG, ...JSON.parse(ph) }
  } catch { /* ignore */ }

  try {
    const w = localStorage.getItem(LS_WINNERS_KEY)
    if (w) winnersHistory = JSON.parse(w)
  } catch { /* ignore */ }

  return { prizes, physicalConfig, winnersHistory }
}

export function saveLocalRaffleState(partial: Partial<RaffleStateData>) {
  try {
    if (partial.prizes !== undefined) {
      localStorage.setItem(LS_PRIZES_KEY, JSON.stringify(partial.prizes))
    }
    if (partial.physicalConfig !== undefined) {
      localStorage.setItem(LS_PHYSICAL_KEY, JSON.stringify(partial.physicalConfig))
    }
    if (partial.winnersHistory !== undefined) {
      localStorage.setItem(LS_WINNERS_KEY, JSON.stringify(partial.winnersHistory))
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME)
      ch.postMessage({ type: 'raffle_state_updated', payload: partial })
      ch.close()
    }
  } catch { /* ignore */ }
}

export async function fetchRemoteRaffleState(): Promise<Partial<RaffleStateData> | null> {
  if (!supabase) return null
  try {
    const [stateRes, prizesRes] = await Promise.all([
      supabase
        .from('raffle_state')
        .select('physical_config, winners_history')
        .eq('id', 'default')
        .maybeSingle(),
      supabase
        .from('raffle_prizes')
        .select('*')
        .order('created_at', { ascending: true }),
    ])

    const prizes: RafflePrize[] | undefined =
      !prizesRes.error && Array.isArray(prizesRes.data)
        ? prizesRes.data.map((row: any) => ({
            id: String(row.id),
            title: String(row.title || ''),
            sponsor: row.description || undefined,
            imageUrl: row.image_url || undefined,
            categories:
              Array.isArray(row.default_categories) && row.default_categories.length > 0
                ? row.default_categories
                : undefined,
            roles:
              typeof row.default_role === 'string' && row.default_role.trim()
                ? (row.default_role.split(',').filter(Boolean) as Array<'acompanante' | 'jugador' | 'fisica'>)
                : undefined,
            winner: row.drawn
              ? {
                  ticketId: '',
                  ticketNumber: row.winner_ticket || '',
                  attendeeName: row.winner_name || '',
                  category: '',
                  role: 'acompanante',
                  timestamp: Date.now(),
                }
              : null,
            createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
          }))
        : undefined

    const stateData = !stateRes.error ? stateRes.data : null

    return {
      prizes,
      physicalConfig: stateData?.physical_config
        ? { ...DEFAULT_PHYSICAL_CONFIG, ...stateData.physical_config }
        : undefined,
      winnersHistory: Array.isArray(stateData?.winners_history)
        ? stateData.winners_history
        : undefined,
    }
  } catch {
    return null
  }
}

export async function pushRemoteRaffleState(partial: Partial<RaffleStateData>): Promise<void> {
  if (!supabase) return
  try {
    // 1. Sincronizar configuración física e historial de ganadores en raffle_state
    if (partial.physicalConfig !== undefined || partial.winnersHistory !== undefined) {
      const updatePayload: Record<string, any> = {
        id: 'default',
        updated_at: new Date().toISOString(),
      }
      if (partial.physicalConfig !== undefined) updatePayload.physical_config = partial.physicalConfig
      if (partial.winnersHistory !== undefined) updatePayload.winners_history = partial.winnersHistory

      await supabase.from('raffle_state').upsert(updatePayload, { onConflict: 'id' })
    }

    // 2. Sincronizar premios en la tabla raffle_prizes
    if (partial.prizes !== undefined) {
      const rows = partial.prizes.map(p => ({
        id: p.id,
        title: p.title,
        description: p.sponsor || null,
        image_url: p.imageUrl || null,
        default_categories: p.categories || [],
        default_role: p.roles && p.roles.length > 0 ? p.roles.join(',') : 'acompanante',
        drawn: Boolean(p.winner),
        winner_name: p.winner?.attendeeName || null,
        winner_ticket: p.winner?.ticketNumber || null,
      }))

      if (rows.length > 0) {
        await supabase.from('raffle_prizes').upsert(rows, { onConflict: 'id' })
      }

      // Borrar premios eliminados que ya no están en la lista
      const { data: existingRows } = await supabase.from('raffle_prizes').select('id')
      if (Array.isArray(existingRows)) {
        const keepIds = new Set(partial.prizes.map(p => p.id))
        const toDelete = existingRows.map((r: any) => r.id).filter(id => !keepIds.has(id))
        if (toDelete.length > 0) {
          await supabase.from('raffle_prizes').delete().in('id', toDelete)
        }
      }
    }
  } catch (err) {
    console.warn('Error sincronizando estado del sorteo en Supabase:', err)
  }
}

export function subscribeRaffleSync(onUpdate: (partial: Partial<RaffleStateData>) => void): () => void {
  const cleanups: Array<() => void> = []

  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME)
    const handler = (ev: MessageEvent) => {
      if (ev.data?.type === 'raffle_state_updated' && ev.data.payload) {
        onUpdate(ev.data.payload)
      }
    }
    ch.addEventListener('message', handler)
    cleanups.push(() => {
      ch.removeEventListener('message', handler)
      ch.close()
    })
  }

  if (typeof window !== 'undefined') {
    const storageHandler = (ev: StorageEvent) => {
      if (ev.key === LS_PRIZES_KEY && ev.newValue) {
        try { onUpdate({ prizes: JSON.parse(ev.newValue) }) } catch { /* ignore */ }
      } else if (ev.key === LS_PHYSICAL_KEY && ev.newValue) {
        try { onUpdate({ physicalConfig: JSON.parse(ev.newValue) }) } catch { /* ignore */ }
      } else if (ev.key === LS_WINNERS_KEY && ev.newValue) {
        try { onUpdate({ winnersHistory: JSON.parse(ev.newValue) }) } catch { /* ignore */ }
      }
    }
    window.addEventListener('storage', storageHandler)
    cleanups.push(() => window.removeEventListener('storage', storageHandler))
  }

  return () => cleanups.forEach(fn => fn())
}

/**
 * Comprime una imagen subida desde archivo a un DataURL ligero (max 720px)
 * para que se guarde rápido y se proyecte nítida en la pantalla del sorteo.
 */
export function compressImageToDataUrl(file: File, maxDim = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Formato de imagen no válido'))
      img.onload = () => {
        const canvas = document.createElement('canvas')
        let { width, height } = img
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width)
            width = maxDim
          } else {
            width = Math.round((width * maxDim) / height)
            height = maxDim
          }
        }
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(String(reader.result))
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        resolve(canvas.toDataURL('image/webp', 0.82))
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}
