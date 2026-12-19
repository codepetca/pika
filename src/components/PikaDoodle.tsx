import type { ReactNode } from 'react'
import type { PikaSeason } from '@/lib/pika-season'

/** Layer the approved accessories around the shared closed-eye silhouette. */
export function PikaDoodle({ season, children }: { season: PikaSeason, children: ReactNode }) {
  switch (season) {
    case 'autumn':
      return (
        <>
          {children}
          <g transform="translate(747 297) rotate(19) scale(.87)">
            <path fill="var(--pika-orange)" d="M-10 61L-125 78L-105 37L-209 -46L-168 -58L-182 -134L-104 -110L-89 -151L-41 -90L-59 -224L-23 -202L11 -293L54 -204L90 -227L63 -89L120 -151L130 -107L209 -133L190 -49L228 -39L117 37L135 78L17 61L20 128L-9 128Z" />
          </g>
        </>
      )
    case 'mid-autumn':
      return (
        <>
          {children}
          <g transform="translate(853 875) scale(.91)">
            <circle fill="var(--pika-mooncake)" cx="0" cy="0" r="151" />
            {Array.from({ length: 12 }, (_, i) => (
              <circle key={i} transform={`rotate(${i * 30})`} fill="var(--pika-mooncake)" cx="0" cy="-139" r="44" />
            ))}
            <circle fill="var(--pika-pastry)" cx="0" cy="0" r="139" />
            <circle cx="0" cy="0" r="107" fill="none" stroke="var(--pika-mooncake)" strokeWidth="13" />
            {Array.from({ length: 5 }, (_, i) => (
              <circle key={i} transform={`rotate(${i * 72})`} fill="var(--pika-mooncake)" cx="0" cy="-49" r="32" />
            ))}
            <circle fill="var(--pika-honey)" cx="0" cy="0" r="21" />
          </g>
          <circle fill="var(--pika-pastry)" cx="1115" cy="208" r="106" />
          <circle fill="var(--pika-moon-light)" cx="1086" cy="175" r="25" />
          <circle fill="var(--pika-moon-light)" cx="1142" cy="157" r="12" />
        </>
      )
    case 'halloween':
      return (
        <>
          {children}
          <g transform="translate(775 361) rotate(16)">
            <path fill="var(--pika-purple)" d="M-186 -30Q-127 -236 -201 -320Q-95 -349 10 -227Q101 -165 179 -18Z" />
            <path fill="var(--pika-orange)" d="M-162 -112Q-8 -137 128 -104L165 -40L-176 -43Z" />
            <path fill="var(--pika-purple-brim)" d="M-283 -4C-267 -90 268 -88 290 -4C299 30 218 -2 0 6C-195 7 -302 45 -283 -4Z" />
          </g>
        </>
      )
    case 'winter':
      return (
        <>
          {children}
          <g transform="translate(775 361) rotate(16)">
            <circle fill="var(--pika-cuff)" cx="0" cy="-330" r="74" />
            <path fill="var(--pika-toque)" d="M-195 -44C-205 -357 203 -357 195 -44Z" />
            <rect fill="var(--pika-cuff)" x="-221" y="-105" width="442" height="118" rx="46" />
            <path fill="none" stroke="var(--pika-knit)" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" d="M-139 -73v48" />
            <path fill="none" stroke="var(--pika-knit)" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" d="M-47 -73v48" />
            <path fill="none" stroke="var(--pika-knit)" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" d="M47 -73v48" />
            <path fill="none" stroke="var(--pika-knit)" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" d="M139 -73v48" />
          </g>
        </>
      )
    case 'chinese-new-year':
      return (
        <>
          {children}
          <g transform="translate(912 835)">
            <path fill="none" stroke="var(--pika-amber)" strokeWidth="21" strokeLinecap="round" strokeLinejoin="round" d="M0 -138V-190M0 100V214" />
            <rect fill="var(--pika-amber)" x="-65" y="-145" width="130" height="283" rx="18" />
            <rect fill="var(--pika-amber)" x="-29" y="153" width="58" height="86" rx="11" />
            <rect fill="var(--pika-lantern)" x="-169" y="-116" width="338" height="232" rx="99" />
            <path fill="none" stroke="var(--pika-lantern-rib)" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" d="M-43 -106Q-119 0 -43 106M43 -106Q119 0 43 106" />
          </g>
        </>
      )
    case 'valentines':
      return (
        <>
          {children}
          <g transform="translate(1100 234) rotate(12)">
            <path fill="var(--pika-heart)" d="M0 120C-228 -22 -74 -151 0 -62C77 -151 218 -22 0 120Z" />
          </g>
        </>
      )
    case 'pi-day':
      return (
        <>
          {children}
          <g transform="translate(633 805) rotate(-8)">
            <path fill="var(--pika-crust)" d="M0 64H410L377 203H31Z" />
            <path fill="var(--pika-cherry)" d="M15 80H395L377 155H30Z" />
            <path fill="var(--pika-pie)" d="M0 72L352 -77L418 72Z" />
            <path fill="none" stroke="var(--pika-pie-edge)" strokeWidth="41" strokeLinecap="round" strokeLinejoin="round" d="M359 -76Q414 -42 418 54" />
            <path fill="none" stroke="var(--pika-pie-vent)" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" d="M221 16l-19 25M292 -10L270 21" />
          </g>
        </>
      )
    case 'st-patricks':
      return (
        <>
          {children}
          <g transform="translate(775 361) rotate(16)">
            <path fill="var(--pika-shamrock)" d="M-157 -254Q-157 -275 -132 -275H132Q157 -275 157 -254L130 -36H-130Z" />
            <rect fill="var(--pika-hatband)" x="-136" y="-116" width="272" height="74" rx="6" />
            <rect fill="var(--pika-amber)" x="-40" y="-126" width="80" height="91" rx="12" />
            <rect fill="var(--pika-hatband)" x="-19" y="-105" width="38" height="49" rx="3" />
            <rect fill="var(--pika-green-brim)" x="-220" y="-48" width="440" height="68" rx="32" />
          </g>
        </>
      )
    case 'spring':
      return (
        <>
          {children}
          <g transform="translate(1045 462) rotate(21)">
            <path fill="var(--pika-pink)" d="M-6 -15C-186 -63 -186 -256 -71 -190Q-11 -158 0 -91Q20 -189 96 -201C186 -217 157 -62 8 -12Z" />
            <path fill="var(--pika-lilac)" d="M0 -44C-131 -142 -127 16 -48 6Q-18 2 0 -25Q53 34 90 -12Q108 -91 0 -44Z" />
            <path fill="none" stroke="currentColor" strokeWidth="17" strokeLinecap="round" strokeLinejoin="round" d="M0 -9V-102" />
            <path fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" d="M-3 -98Q-2 -149 -30 -165M3 -98Q4 -149 28 -165" />
          </g>
        </>
      )
    case 'april-fools':
      return (
        <g transform="rotate(180 625 622)">
          {children}
        </g>
      )
    case 'earth-day':
      return (
        <>
          {children}
          <path fill="none" stroke="var(--pika-stem)" strokeWidth="28" strokeLinecap="round" strokeLinejoin="round" d="M724 310Q758 210 716 122" />
          <path fill="var(--pika-leaf)" d="M733 203Q572 203 539 34Q706 26 733 203Z" />
          <path fill="var(--pika-lime)" d="M741 215Q721 28 948 7Q923 199 741 215Z" />
        </>
      )
    case 'may-the-fourth':
      return (
        <g transform="translate(1 23) scale(.97)">
          {children}
          <g transform="translate(786 947) rotate(26)">
            <rect fill="var(--pika-blade)" x="-48" y="-952" width="96" height="774" rx="48" />
            <rect fill="var(--pika-glow)" x="-19" y="-920" width="38" height="735" rx="19" />
            <rect fill="var(--pika-hilt)" x="-55" y="-210" width="110" height="318" rx="20" />
            <rect fill="var(--pika-grip)" x="-65" y="-194" width="130" height="56" rx="9" />
            <rect fill="var(--pika-grip)" x="-60" y="47" width="120" height="43" rx="8" />
            <circle fill="var(--pika-lantern)" cx="0" cy="-64" r="22" />
          </g>
        </g>
      )
    case 'summer':
      return (
        <g transform="translate(105 47) scale(.95)">
          <g transform="translate(242 242) rotate(-24)">
            <path fill="none" stroke="var(--pika-wood)" strokeWidth="28" strokeLinecap="round" strokeLinejoin="round" d="M0 -257V740" />
            <path fill="var(--pika-coral)" d="M-327 1Q-250 -226 0 -224Q237 -220 326 1Q232 -41 114 1Q-15 -40 -112 1Q-229 -38 -327 1Z" />
            <path fill="var(--pika-sand)" d="M-112 1Q-97 -145 0 -224Q105 -145 114 1Q-15 -40 -112 1Z" />
          </g>
          {children}
          <path fill="none" stroke="var(--pika-teal)" strokeWidth="36" strokeLinecap="round" strokeLinejoin="round" d="M428 420L633 480M961 459L1004 465" />
          <path fill="var(--pika-teal)" d="M604 455Q742 421 954 442L989 454L979 491Q957 667 806 666Q643 671 628 506Z" />
          <path fill="var(--pika-lens)" d="M662 489Q775 463 941 479Q930 631 804 630Q678 630 662 489Z" />
          <path fill="var(--pika-reflection)" d="M867 480L895 480L832 626L805 630Z" />
          <path fill="var(--pika-trim)" d="M726 539C747 481 829 481 850 539C857 559 831 568 822 549C807 519 769 519 754 549C745 568 719 559 726 539Z" />
        </g>
      )
    default:
      return children
  }
}
