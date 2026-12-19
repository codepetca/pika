'use client'

import { useEffect, useState } from 'react'
import { PikaDoodle } from './PikaDoodle'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { getPikaSeason, type PikaSeason } from '@/lib/pika-season'

/** Inline brand artwork keeps the drawer and app bar independent of image loads. */
function PikaMark({ season, className, decorative = false }: {
  season: PikaSeason
  className: string
  decorative?: boolean
}) {
  const festive = season === 'christmas' || season === 'new-year'
  const coversHead = festive || season === 'winter' || season === 'autumn'
    || season === 'halloween' || season === 'st-patricks'
  const viewBox = season === 'everyday' ? '140 156 970 940'
    : festive ? '170 15 920 1080' : '0 -120 1250 1250'
  return (
    <svg
      className={`pika-logo block shrink-0 ${className}`}
      viewBox={viewBox}
      fill="currentColor"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'Pika'}
      aria-hidden={decorative || undefined}
      data-pika-season={season}
    >
      {/* Cutouts let the underlying classroom colour show through. */}
      <PikaDoodle season={season}>
        <g transform={festive ? 'translate(55 99) scale(.92)' : undefined}>
          <path fillRule="evenodd" d={`
            M385 573C229 514 214 300 354 221C451 164 557 202 642 280L680 281
            C752 138 1004 190 985 399Q984 424 974 448L997 487
            C1157 617 1035 749 754 817Q739 821 739 837V984Q739 1049 674 1049H469
            C267 1049 179 990 179 840C179 710 255 608 385 573Z
            ${coversHead ? '' : 'M656 300Q860 306 967 478Q827 317 665 316Z'}
            M726 539C747 481 829 481 850 539C857 559 831 568 822 549
            C807 519 769 519 754 549C745 568 719 559 726 539Z`} />
        </g>
      </PikaDoodle>
      {season === 'christmas' && (
        <g stroke="currentColor" strokeWidth="13" strokeLinejoin="round">
          <circle cx="341" cy="220" r="59" fill="var(--pika-trim)" />
          <path fill="var(--pika-ice)" stroke="none" d="M289 221Q363 280 384 187A54 54 0 1 1 289 221" />
          <path fill="var(--pika-red)" d="M483 282Q537 143 388 202C361 210 344 188 365 154C469 -9 706 16 839 369L574 348Q535 302 483 282Z" />
          <path fill="var(--pika-fold)" stroke="none" d="M374 197Q463 114 567 181Q590 190 622 168L565 224Q537 259 541 300L495 279Q529 144 390 196Z" />
          <path fill="var(--pika-trim)" stroke="currentColor" strokeWidth="13" d="M575 345C727 249 1018 433 955 519Q948 530 933 531Q805 415 611 420Q600 376 575 345Z" />
          <path fill="var(--pika-ice)" stroke="none" d="M611 390Q791 365 946 521L935 525Q809 409 616 414Z" />
        </g>
      )}
      {season === 'new-year' && (
        <g fill="var(--pika-gold)">
          <path fill="var(--pika-blue)" d="M579 349L684 173L837 453Q728 409 614 428Q604 383 579 349Z" />
          <path d="M579 349Q652 295 739 272L768 325Q686 344 603 397Z" />
          <path d="M683 105L703 140L747 145L714 175L723 218L683 197L644 218L652 175L621 145L664 140Z" />
          <path d="M549 198Q555 222 581 229Q556 234 549 261Q544 235 518 229Q543 223 549 198M805 213Q809 234 830 240Q809 244 805 267Q800 245 780 240Q801 235 805 213" />
          <path fill="var(--pika-trim)" d="M611 418Q786 378 946 540Q777 409 617 438Z" />
        </g>
      )}
    </svg>
  )
}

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
