import { motion } from 'motion/react';
import { useId } from 'react';

interface CreditPackageArtworkProps {
  packageId: string;
  compact?: boolean;
}

const coinPositions = [
  { x: 18, y: 59, r: -18, d: 0 },
  { x: 31, y: 45, r: 12, d: 0.12 },
  { x: 43, y: 61, r: -8, d: 0.24 },
  { x: 55, y: 43, r: 22, d: 0.36 },
  { x: 68, y: 59, r: -12, d: 0.48 },
  { x: 80, y: 46, r: 16, d: 0.6 },
  { x: 25, y: 72, r: 10, d: 0.72 },
  { x: 39, y: 76, r: -15, d: 0.84 },
  { x: 53, y: 70, r: 18, d: 0.96 },
  { x: 69, y: 74, r: -7, d: 1.08 },
  { x: 83, y: 68, r: 13, d: 1.2 },
  { x: 16, y: 43, r: -22, d: 1.32 },
];

function Coin({ x, y, r, d, gradientId }: (typeof coinPositions)[number] & { gradientId: string }) {
  return (
    <motion.g
      initial={{ opacity: 0, y: -18, rotate: r - 20 }}
      animate={{ opacity: 1, y: [0, -4, 0], rotate: [r, r + 5, r] }}
      transition={{ opacity: { delay: d, duration: 0.35 }, y: { delay: d, duration: 2.2, repeat: Infinity }, rotate: { delay: d, duration: 2.2, repeat: Infinity } }}
      style={{ transformOrigin: `${x}px ${y}px` }}
    >
      <circle cx={x} cy={y} r="10" fill={`url(#${gradientId})`} stroke="#fff1b8" strokeWidth="2" />
      <circle cx={x} cy={y} r="6" fill="none" stroke="#92400e" strokeWidth="1.5" />
      <text x={x} y={y + 3.5} textAnchor="middle" fill="#78350f" fontSize="8" fontWeight="800">F</text>
    </motion.g>
  );
}

export function CreditPackageArtwork({ packageId, compact = false }: CreditPackageArtworkProps) {
  const id = useId().replace(/:/g, '');
  const coinGradientId = `coin-gold-${id}`;
  const bagGradientId = `bag-brown-${id}`;
  const chestGradientId = `chest-wood-${id}`;
  const tier = packageId === 'enterprise' ? 'chest' : packageId === 'business' ? 'vault' : packageId === 'growth' ? 'sack' : 'coins';
  const sizeClass = compact ? 'h-16 w-20' : 'h-24 w-28';

  return (
    <motion.div
      aria-hidden="true"
      className={`relative shrink-0 ${sizeClass}`}
      animate={{ y: [0, -4, 0] }}
      transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
    >
      <svg viewBox="0 0 100 90" className="h-full w-full overflow-visible">
        <defs>
          <radialGradient id={coinGradientId} cx="35%" cy="25%">
            <stop offset="0" stopColor="#fff7c2" />
            <stop offset=".42" stopColor="#fbbf24" />
            <stop offset="1" stopColor="#b45309" />
          </radialGradient>
          <linearGradient id={bagGradientId} x1="0" x2="1">
            <stop stopColor="#78350f" />
            <stop offset=".55" stopColor="#d97706" />
            <stop offset="1" stopColor="#451a03" />
          </linearGradient>
          <linearGradient id={chestGradientId} x1="0" x2="1">
            <stop stopColor="#7c2d12" />
            <stop offset=".5" stopColor="#f59e0b" />
            <stop offset="1" stopColor="#451a03" />
          </linearGradient>
        </defs>

        {tier === 'coins' && (
          <>
            <ellipse cx="50" cy="77" rx="34" ry="7" fill="#f59e0b" opacity=".18" />
            {coinPositions.map(coin => <Coin key={`${coin.x}-${coin.y}`} {...coin} gradientId={coinGradientId} />)}
          </>
        )}

        {tier === 'sack' && (
          <>
            <motion.path
              d="M36 27 C31 40 22 48 21 66 C20 79 31 84 50 84 C69 84 80 78 78 65 C76 48 67 39 63 27 Z"
              fill={`url(#${bagGradientId})`}
              stroke="#fbbf24"
              strokeWidth="2"
              animate={{ rotate: [-2, 2, -2] }}
              transition={{ duration: 2.8, repeat: Infinity }}
              style={{ transformOrigin: '50px 80px' }}
            />
            <path d="M36 27 C40 33 59 33 63 27" fill="none" stroke="#fde68a" strokeWidth="5" />
            <path d="M39 28 C43 24 57 24 61 28" fill="none" stroke="#451a03" strokeWidth="3" />
            {coinPositions.slice(0, 9).map(coin => <Coin key={`${coin.x}-${coin.y}`} {...coin} gradientId={coinGradientId} />)}
          </>
        )}

        {tier === 'vault' && (
          <>
            <rect x="18" y="26" rx="10" ry="10" width="64" height="54" fill="#312e2b" stroke="#fbbf24" strokeWidth="3" />
            <rect x="24" y="33" rx="6" width="52" height="39" fill="#18181b" stroke="#92400e" strokeWidth="2" />
            <motion.circle cx="50" cy="52" r="13" fill={`url(#${coinGradientId})`} stroke="#fef3c7" strokeWidth="2" animate={{ rotate: [0, 360] }} transition={{ duration: 7, repeat: Infinity, ease: 'linear' }} style={{ transformOrigin: '50px 52px' }} />
            <circle cx="50" cy="52" r="4" fill="#78350f" />
            <path d="M50 39 V45 M50 59 V65 M37 52 H43 M57 52 H63" stroke="#78350f" strokeWidth="2" />
            {coinPositions.slice(1, 10).map(coin => <Coin key={`${coin.x}-${coin.y}`} {...coin} gradientId={coinGradientId} />)}
          </>
        )}

        {tier === 'chest' && (
          <>
            <motion.path
              d="M15 42 C15 27 28 19 50 19 C72 19 85 27 85 42 Z"
              fill={`url(#${chestGradientId})`}
              stroke="#fef3c7"
              strokeWidth="2"
              animate={{ rotate: [-1, 1, -1] }}
              transition={{ duration: 3.2, repeat: Infinity }}
              style={{ transformOrigin: '50px 42px' }}
            />
            <rect x="15" y="42" width="70" height="36" rx="5" fill={`url(#${chestGradientId})`} stroke="#fef3c7" strokeWidth="2" />
            <rect x="44" y="42" width="12" height="36" fill="#fbbf24" opacity=".85" />
            <rect x="46" y="51" width="8" height="10" rx="2" fill="#451a03" />
            {coinPositions.map(coin => <Coin key={`${coin.x}-${coin.y}`} {...coin} gradientId={coinGradientId} />)}
            <motion.g animate={{ opacity: [0.2, 1, 0.2], scale: [0.7, 1.2, 0.7] }} transition={{ duration: 1.7, repeat: Infinity }}>
              <circle cx="22" cy="21" r="2" fill="#fde68a" />
              <circle cx="82" cy="30" r="2.5" fill="#fde68a" />
              <circle cx="74" cy="14" r="1.5" fill="#fde68a" />
            </motion.g>
          </>
        )}
      </svg>
    </motion.div>
  );
}
