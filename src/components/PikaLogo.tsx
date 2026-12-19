'use client'

import { useEffect, useState } from 'react'
import { PikaMark } from './PikaMark'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { getPikaSeason } from '@/lib/pika-season'

export function PikaLogo({ className = 'w-8 h-8' }: { className?: string }) {
  const today = useTorontoToday()
  // The server and the hydrating client can be on opposite sides of midnight.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return <PikaMark className={className} season={mounted ? getPikaSeason(today) : 'everyday'} />
}

export function PikaDailyDoodle({ today }: { today: string }) {
  const season = getPikaSeason(today)
  if (season === 'everyday') return null
  // Borrow 8px from the top padding and 4px from the gap below the 20px date row.
  return <PikaMark decorative season={season} className="pointer-events-none -mt-2 -mb-1 h-8 w-8" />
}
