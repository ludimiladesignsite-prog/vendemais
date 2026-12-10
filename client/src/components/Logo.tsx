export function Logo({ size = 64 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" role="img" aria-label="VendeMais">
      <defs>
        <linearGradient id="vmGreen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0e9f6e" />
          <stop offset="100%" stopColor="#067a52" />
        </linearGradient>
        <linearGradient id="vmPink" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ec4899" />
          <stop offset="100%" stopColor="#d6247f" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="84" height="84" rx="22" fill="#e3f7ee" />
      {/* sacola de compras */}
      <path d="M28 40h40l-4.5 34a6 6 0 0 1-6 5h-19a6 6 0 0 1-6-5L28 40z" fill="url(#vmGreen)" />
      <path d="M38 40v-6a10 10 0 0 1 20 0v6" fill="none" stroke="#067a52" strokeWidth="5" strokeLinecap="round" />
      {/* seta de gráfico subindo */}
      <polyline points="34 62 46 52 54 58 68 42" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M68 42h-8M68 42v8" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="74" cy="26" r="9" fill="url(#vmPink)" />
      <text x="74" y="30.5" textAnchor="middle" fontSize="11" fontWeight="900" fill="#fff" fontFamily="Arial, sans-serif">+</text>
    </svg>
  );
}

export function BrandName({ size = 34 }: { size?: number }) {
  return (
    <span style={{ fontSize: size, fontWeight: 900, letterSpacing: '-0.02em', lineHeight: 1 }}>
      Vende<em style={{ fontStyle: 'normal', color: '#ec4899' }}>Mais</em>
    </span>
  );
}
