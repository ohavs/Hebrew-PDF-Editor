import React, { useId } from 'react'
import type { ToolId } from '../tools/catalog'

/*
 * What a tool does, shown on paper. Drawn for this app on a 96x96 table; no two
 * share an outline, so a tool is found by its shape before its name is read.
 *
 * <Go to="…"> is a part that moves: it goes there under the pointer, and plays
 * the move once when `play` is set. The rest is ui.css, under "tools on paper".
 */
const INK = '#14171c', GREEN = '#4fb944', LEAF = '#b9f5ae', YELLOW = '#ffe600', RULE = '#cbd0d8'

const Go: React.FC<{ to: string; children: React.ReactNode; at?: string; late?: boolean }> = ({ to, at, late, children }) => (
  <g className="go" style={{ '--to': to, transformOrigin: at, animationDelay: late ? '.12s' : undefined } as React.CSSProperties}>{children}</g>
)

/** A sheet of paper. x, y is its corner; `r` turns it about its middle. */
const Page: React.FC<{ x: number; y: number; w?: number; h?: number; r?: number; fill?: string; children?: React.ReactNode }> =
  ({ x, y, w = 42, h = 56, r = 0, fill = '#fff', children }) => (
    <g transform={`rotate(${r} ${x + w / 2} ${y + h / 2}) translate(${x} ${y})`}>
      <rect width={w} height={h} rx="3" fill={fill} stroke="#14171c" strokeOpacity=".16" strokeWidth=".8" />
      {children}
    </g>
  )

/** Lines of writing, right to left. Each number is a line's length; 0 leaves a gap. */
const Text: React.FC<{ x: number; y: number; w: number[]; step?: number; c?: string }> = ({ x, y, w, step = 6, c = RULE }) => (
  <g stroke={c} strokeWidth="2.6" strokeLinecap="round">
    {w.map((n, i) => n > 0 && <path key={i} d={`M${x} ${y + i * step}h${-n}`} />)}
  </g>
)
const Big: React.FC<{ x: number; y: number; size: number; c?: string; children: string }> = ({ x, y, size, c = INK, children }) => (
  <text x={x} y={y} fontSize={size} fill={c} fontWeight="800" textAnchor="middle" direction="ltr">{children}</text>
)
/** Hills and a sun. */
const Picture: React.FC<{ x: number; y: number; w: number; h: number }> = ({ x, y, w, h }) => (
  <svg x={x} y={y} width={w} height={h} viewBox="0 0 40 30" preserveAspectRatio="xMidYMid slice">
    <rect width="40" height="30" fill={LEAF} /><circle cx="29" cy="9" r="4.5" fill={YELLOW} />
    <path d="M-2 30L13 11l12 14 6-6 12 11z" fill={GREEN} /><path d="M-2 30l9-9 11 9z" fill={INK} />
  </svg>
)
const PdfTag = () => <><rect x="5" y="6" width="21" height="10" rx="2" fill={INK} /><Big x={15.5} y={13.8} size={7.4} c="#fff">PDF</Big></>
const Sheet3 = ({ rows }: { rows: number[] }) => (
  <g>
    <rect width="44" height="11" rx="3" fill={GREEN} />
    {rows.map((n, i) => <rect key={i} x={n % 3 * 14.67} y={11 + Math.floor(n / 3) * 11} width="14.67" height="11" fill={i ? LEAF : YELLOW} />)}
    <path d="M14.67 0v55M29.33 0v55M0 11h44M0 22h44M0 33h44M0 44h44" stroke={INK} strokeOpacity=".28" strokeWidth=".9" />
  </g>
)

const ART = {
  organize: <>
    <Page x={10} y={27} w={30} h={42} r={-9}><Big x={15} y={29} size={20} c={RULE}>1</Big></Page>
    <Page x={56} y={27} w={30} h={42} r={9}><Big x={15} y={29} size={20} c={RULE}>3</Big></Page>
    <Go to="translate(0px, 11px)"><Page x={32} y={10} w={32} h={45} fill={GREEN}><Big x={16} y={31} size={22} c="#fff">2</Big></Page></Go>
  </>,
  batch: <>
    <Page x={6} y={12} w={36} h={48} r={-4}><Text x={30} y={10} w={[24, 18, 24]} /></Page>
    <Page x={29} y={20} w={36} h={48} r={-4}><Text x={30} y={10} w={[24, 20, 24]} /></Page>
    <Page x={52} y={28} w={36} h={48} r={-4}><Text x={30} y={10} w={[22, 24, 16]} /></Page>
    <Go to="translate(-6px, 3px)"><path d="M8 74h52l-7-8M60 74l-7 8" fill="none" stroke={GREEN} strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" /></Go>
  </>,
  crop: <>
    <Page x={18} y={14} w={60} h={70}><Picture x={13} y={19} w={34} h={32} /></Page>
    <Go to="translate(4px, 4px)"><path d="M24 9v14M10 26h43" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" /><path d="M24 23v41" stroke={INK} strokeWidth="5" strokeLinecap="round" /></Go>
    <Go to="translate(-4px, -4px)"><path d="M72 88V74M86 71H43" fill="none" stroke={GREEN} strokeWidth="5" strokeLinecap="round" /><path d="M72 74V33" stroke={GREEN} strokeWidth="5" strokeLinecap="round" /></Go>
  </>,
  merge: <>
    <Go to="translate(9px, 0px) rotate(9deg)"><Page x={9} y={22} r={-13} fill={LEAF}><Text x={35} y={10} w={[26, 20, 28, 0, 14]} c={GREEN} /></Page></Go>
    <Go to="translate(-9px, 0px) rotate(-9deg)"><Page x={45} y={18} r={11}><Text x={35} y={10} w={[28, 22, 27, 18, 28, 12]} /></Page></Go>
  </>,
  split: <>
    <Go to="translate(-3px, -5px) rotate(-4deg)">
      <path d="M27 10h42a3 3 0 013 3v29l-6 5-6-5-6 5-6-5-6 5-6-5-6 5-6-5V13a3 3 0 013-3z" fill="#fff" stroke={INK} strokeOpacity=".16" strokeWidth=".8" />
      <Text x={64} y={20} w={[30, 24, 32]} />
    </Go>
    <Go to="translate(3px, 5px) rotate(4deg)">
      <path d="M24 50l6 5 6-5 6 5 6-5 6 5 6-5 6 5 6-5v33a3 3 0 01-3 3H27a3 3 0 01-3-3z" fill={YELLOW} />
      <Text x={64} y={64} w={[32, 22, 28]} c={INK} />
    </Go>
  </>,
  extract: <>
    <Page x={27} y={33} w={46} h={50} r={5} fill={RULE} /><Page x={25} y={33} w={46} h={50} r={2} fill="#e8ebef" />
    <Go to="translate(-3px, -9px) rotate(-3deg)"><Page x={27} y={9} w={40} h={54} r={-5} fill={GREEN}><Text x={33} y={10} w={[25, 19, 26]} c="#fff" /></Page></Go>
    <Page x={24} y={43} w={48} h={43}><Text x={41} y={11} w={[32, 26, 33, 20]} /></Page>
  </>,
  reverse: <>
    <Go to="translate(28px, 22px)"><Page x={11} y={12} w={34} h={46} fill={INK}><Big x={17} y={32} size={24} c="#fff">1</Big></Page></Go>
    <Go to="translate(-28px, -22px)"><Page x={48} y={36} w={34} h={46}><Big x={17} y={32} size={24}>9</Big></Page></Go>
    <g fill="none" stroke={GREEN} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"><path d="M56 16q19 0 19 13M69 24l6 6 6-6M39 79q-19 0-19-13M26 71l-6-6-6 6" /></g>
  </>,
  'page-numbers': <>
    <Page x={24} y={9} w={48} h={66} r={-3}><Text x={41} y={12} w={[31, 24, 33, 28, 32, 17]} step={6.5} /></Page>
    <Go to="scale(1.16) rotate(-8deg)" at="59px 69px"><circle cx="59" cy="69" r="16" fill={YELLOW} /><Big x={59} y={77} size={22}>7</Big></Go>
  </>,
  'to-image': <>
    <Page x={20} y={8} w={46} h={60} r={-6}><PdfTag /><Text x={39} y={24} w={[30, 24, 30]} /></Page>
    <Go to="translate(3px, 6px) rotate(5deg)"><Page x={31} y={42} w={50} h={41} r={7}><Picture x={4} y={4} w={42} h={33} /></Page></Go>
  </>,
  'from-image': <>
    <Go to="translate(3px, 12px) rotate(4deg)"><Page x={16} y={9} w={40} h={33} r={-12}><Picture x={3.5} y={3.5} w={33} h={26} /></Page></Go>
    <Go to="translate(-3px, 14px) rotate(-5deg)" late><Page x={45} y={11} w={38} h={32} r={10} fill={YELLOW}><circle cx="19" cy="16" r="8" fill={INK} /></Page></Go>
    <Page x={22} y={37} w={52} h={49}><PdfTag /><Text x={45} y={27} w={[36, 28, 34]} /></Page>
  </>,
  'to-word': <>
    <Page x={12} y={10} w={42} h={56} r={-8}><PdfTag /><Text x={36} y={24} w={[27, 20, 28, 23]} /></Page>
    <Go to="translate(5px, 4px) rotate(5deg)"><Page x={38} y={25} w={45} h={59} r={5}><Big x={22.5} y={31} size={29} c={GREEN}>W</Big><Text x={38} y={41} w={[31, 24]} /></Page></Go>
  </>,
  'from-word': <>
    <Go to="translate(-4px, -3px) rotate(-5deg)"><Page x={41} y={9} w={43} h={56} r={9}><Big x={21.5} y={30} size={28}>W</Big><Text x={36} y={40} w={[28, 20]} /></Page></Go>
    <Page x={15} y={27} w={45} h={59} r={-3} fill={GREEN}><Big x={22.5} y={28} size={17} c="#fff">PDF</Big><Text x={38} y={38} w={[31, 24, 29]} c={LEAF} /></Page>
  </>,
  'to-excel': <>
    <Page x={12} y={9} w={40} h={54} r={-9}><PdfTag /><Text x={34} y={24} w={[25, 19, 26]} /></Page>
    <Go to="translate(3px, 3px) rotate(3deg)"><Page x={37} y={28} w={44} h={55} r={3}><Sheet3 rows={[4, 2, 9, 7]} /></Page></Go>
  </>,
  flipbook: <>
    <path d="M48 28C38 19 22 18 9 22v49c13-4 29-3 39 6z" fill="#fff" stroke={INK} strokeOpacity=".16" strokeWidth=".8" />
    <path d="M48 28c10-9 26-10 39-6v49c-13-4-29-3-39 6z" fill={LEAF} />
    <Picture x={14} y={31} w={27} h={26} />
    <path d="M56 36q11-6 24-4M56 44q11-6 24-4M56 52q8-4 17-4" stroke={GREEN} strokeWidth="2.6" strokeLinecap="round" fill="none" />
    <Go to="scaleX(-0.7) skewY(-6deg)" at="48px 50px"><path d="M48 28C52 14 62 9 75 8v47c-13 2-23 8-27 22z" fill={YELLOW} /></Go>
  </>,
  unlock: <>
    <Page x={19} y={8} w={46} h={62} r={-5}><Text x={39} y={12} w={[31, 24, 32, 27]} /></Page>
    <Go to="rotate(24deg) translate(1px, -3px)" at="73px 55px"><path d="M49 57V45a12 12 0 0124 0v12" fill="none" stroke={INK} strokeWidth="5.6" strokeLinecap="round" /></Go>
    <rect x="41" y="53" width="40" height="33" rx="7" fill={GREEN} /><path d="M61 66v8" stroke={INK} strokeWidth="5.6" strokeLinecap="round" />
  </>,
  protect: <>
    <Page x={14} y={10} w={54} h={72} r={-4} fill={LEAF}><Text x={45} y={13} w={[33, 25, 34]} c={GREEN} /></Page>
    <circle cx="42" cy="55" r="15" fill={INK} /><path d="M42 49a4.4 4.4 0 012.6 8l1.6 6h-8.4l1.6-6a4.4 4.4 0 012.6-8z" fill="#fff" />
    <Go to="translate(-9px, 0px)"><path d="M61 55h20M61 55v7M67 55v5" fill="none" stroke={YELLOW} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /><circle cx="83" cy="55" r="7.5" fill="none" stroke={YELLOW} strokeWidth="5" /></Go>
  </>,
  details: <>
    <Page x={13} y={12} w={50} h={68} r={-5}><Text x={42} y={14} w={[30, 22, 31, 0, 26, 30, 17]} /></Page>
    <Go to="rotate(-14deg)" at="59px 27px">
      <path d="M59 27c7-1 11 4 10 13" fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M69 35l14 11v32a4 4 0 01-4 4H59a4 4 0 01-4-4V46z" fill={YELLOW} /><circle cx="69" cy="45" r="3.4" fill="#fff" />
      <path d="M76 58H62M76 65H66M76 72H63" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
    </Go>
  </>,
  sign: <>
    <Page x={17} y={12} w={56} h={72} r={-3}>
      <Text x={49} y={12} w={[37, 29, 38, 22]} /><path d="M9 60h38" stroke={RULE} strokeWidth="1.6" />
      <path className="ink" pathLength="1" d="M10 54c6-3 9-20 14-19s-5 20 1 18 6-10 9-9-2 9 2 9 4-5 10-5" fill="none" stroke={INK} strokeWidth="2.8" strokeLinecap="round" />
    </Page>
    <Go to="translate(7px, -4px) rotate(7deg)"><g transform="rotate(38 67 52)"><path d="M62 18h10v29l-5 11-5-11z" fill={YELLOW} /><path d="M62 47h10l-5 11z" fill={INK} /><rect x="62" y="13" width="10" height="9" rx="2.5" fill={INK} /></g></Go>
  </>,
  compress: <>
    <Go to="scaleY(.68)" at="48px 48px">
      <path d="M25 18h46l-6 12 6 12-6 12 6 12-6 12H25l6-12-6-12 6-12-6-12 6-12z" fill="#fff" stroke={INK} strokeOpacity=".16" strokeWidth=".8" />
      <path d="M31 30h34l6 12H25zM31 54h34l6 12H25z" fill={RULE} />
    </Go>
    <Go to="translate(0px, 10px)"><rect x="17" y="10" width="62" height="10" rx="5" fill={GREEN} /></Go>
    <Go to="translate(0px, -10px)"><rect x="17" y="76" width="62" height="10" rx="5" fill={GREEN} /></Go>
  </>,
  watermark: <>
    <Page x={20} y={9} w={56} h={76} r={2}><Text x={48} y={13} w={[37, 30, 39, 26, 36, 33, 38, 20]} step={7.2} /></Page>
    <Go to="rotate(8deg) scale(1.08)" at="48px 48px"><g transform="rotate(-32 48 48)"><rect x="7" y="37" width="82" height="23" rx="3" fill={GREEN} fillOpacity=".9" /><Big x={48} y={54.5} size={17} c="#fff">טיוטה</Big></g></Go>
  </>,
  compare: <>
    <Page x={7} y={19} w={40} h={56} r={-4}><Text x={33} y={11} w={[25, 19, 0, 25, 17]} step={7.5} /><rect x="6" y="22" width="29" height="8" rx="2" fill={YELLOW} /></Page>
    <Page x={49} y={19} w={40} h={56} r={4}><Text x={33} y={11} w={[25, 19, 0, 25, 17]} step={7.5} /><rect x="11" y="22" width="24" height="8" rx="2" fill={GREEN} /></Page>
    <Go to="translate(-17px, 3px)"><circle cx="60" cy="50" r="15" fill="#fff" fillOpacity=".35" stroke={INK} strokeWidth="4.4" /><path d="M71 61l11 12" stroke={INK} strokeWidth="6.4" strokeLinecap="round" /></Go>
  </>,
  marks: <>
    <Page x={19} y={10} w={54} h={72} r={-3}><Text x={46} y={12} w={[36, 28, 37, 0, 0, 0, 30, 35]} /><g fill="none" stroke={GREEN} strokeWidth="3"><circle cx="24" cy="39" r="13" /><path d="M18 39l4.5 4.5L31 35" strokeLinecap="round" strokeLinejoin="round" /></g></Page>
    <Go to="translate(-15px, 4px) rotate(-8deg)"><g transform="rotate(-28 64 56)"><path d="M46 47h40a4 4 0 014 4v13a4 4 0 01-4 4H46a4 4 0 01-4-4V51a4 4 0 014-4z" fill={YELLOW} /><path d="M58 47h28a4 4 0 014 4v13a4 4 0 01-4 4H58z" fill={INK} /></g></Go>
  </>,
  create: <>
    <Page x={26} y={12} w={52} h={70} r={5} fill={LEAF} />
    <Go to="rotate(-4deg)" at="48px 80px"><Page x={20} y={12} w={52} h={70} r={-2}><path d="M26 24v22M15 35h22" stroke={INK} strokeWidth="5" strokeLinecap="round" /></Page></Go>
  </>,
  open: <>
    <path d="M12 30a5 5 0 015-5h20l7 8h35a5 5 0 015 5v30H12z" fill={INK} />
    <Go to="translate(0px, -9px) rotate(-3deg)"><Page x={27} y={13} w={42} h={56} r={-3}><Text x={35} y={11} w={[28, 21, 27]} /></Page></Go>
    <path d="M8 45h80l-6 35a5 5 0 01-5 4H19a5 5 0 01-5-4z" fill={GREEN} />
  </>,
  star: <>
    <Page x={20} y={11} w={50} h={68} r={-5}><Text x={42} y={12} w={[33, 25, 34, 28]} /></Page>
    <Go to="rotate(20deg) scale(1.1)" at="62px 62px"><path d="M62 41l6.4 13.2 14.6 2-10.6 10.1 2.6 14.4L62 73.8l-13 6.9 2.6-14.4L41 56.200l14.600-2z" fill={YELLOW} stroke={INK} strokeWidth="2.6" strokeLinejoin="round" /></Go>
  </>,
  trash: <>
    <Go to="translate(3px, 8px) rotate(8deg)"><Page x={29} y={7} w={36} h={46} r={-9}><Text x={30} y={10} w={[23, 17, 22]} /></Page></Go>
    <path d="M20 38h56l-5 43a6 6 0 01-6 5H31a6 6 0 01-6-5z" fill={INK} /><path d="M38 50l2 24M48 50v24M58 50l-2 24" stroke="#fff" strokeOpacity=".45" strokeWidth="3" strokeLinecap="round" />
  </>,
} satisfies Record<ToolId | 'create' | 'open' | 'star' | 'trash', React.ReactNode>

export type ArtName = keyof typeof ART

export const Art: React.FC<{ name: ArtName; size?: number; play?: boolean }> = ({ name, size = 96, play }) => (
  <svg className={`art${play ? ' play' : ''}`} viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">{ART[name]}</svg>
)

/** A folder with the first pages of what is in it. The empty one is for making a new one. */
export const FolderArt: React.FC<{ pages: string[]; size?: number; fresh?: boolean }> = ({ pages, size = 96, fresh }) => {
  const id = useId()
  if (fresh) return (
    <svg className="art flat" viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <path d="M12 30a5 5 0 015-5h20l7 8h35a5 5 0 015 5v41a5 5 0 01-5 5H17a5 5 0 01-5-5z" fill="none" stroke="currentColor" strokeOpacity=".45" strokeWidth="2.4" strokeDasharray="6 5" strokeLinejoin="round" />
      <Go to="rotate(90deg)" at="48px 58px"><path d="M48 47v22M37 58h22" stroke="currentColor" strokeWidth="4.6" strokeLinecap="round" /></Go>
    </svg>
  )
  const three = pages.slice(0, 3)
  return (
    <svg className="art" viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <clipPath id={id}><rect width="38" height="52" rx="2.5" /></clipPath>
      <path d="M12 30a5 5 0 015-5h20l7 8h35a5 5 0 015 5v30H12z" style={{ fill: 'var(--table)' }} />
      {three.map((src, i) => {
        // The last one opened stands in the middle, in front
        const [x, y, r] = three.length === 1 ? [29, 13, -3] : [[31, 11, -2], [14, 19, -9], [46, 18, 8]][i]
        return { i, el: (
          <Go key={i} to={`translate(0px, ${i ? -5 : -8}px)`} late={!!i}>
            <Page x={x} y={y} w={38} h={52} r={r}>
              {src && <image href={src} width="38" height="52" preserveAspectRatio="xMidYMin slice" clipPath={`url(#${id})`} />}
            </Page>
          </Go>
        ) }
      }).reverse().map(p => p.el)}
      <path d="M8 45h80l-6 35a5 5 0 01-5 4H19a5 5 0 01-5-4z" fill={GREEN} />
    </svg>
  )
}
