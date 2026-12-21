export function Header({ logoUrl }: { logoUrl?: string | null }) {
  return (
    <header className="relative w-full z-40 flex items-center justify-between px-4 sm:px-6 py-2.5 sm:py-3.5 bg-white border-b border-gray-100/80" dir="ltr">
      {/* Left corner: Logo */}
      <div className="flex items-center shrink-0">
        {logoUrl ? (
          <img
            src={logoUrl}
            alt="Logo"
            className="h-20 sm:h-28 w-auto max-w-[150px] sm:max-w-[280px] object-contain object-left drop-shadow-sm"
          />
        ) : (
          <div className="h-20 w-20 sm:h-28 sm:w-28 bg-gray-50 rounded-xl flex items-center justify-center text-xs sm:text-sm font-bold text-gray-400 border border-gray-200/60 shadow-sm">
            شعار
          </div>
        )}
      </div>

      {/* Top Center: Grey phrase */}
      <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 pointer-events-none">
        <span className="text-gray-400 font-medium text-[10px] sm:text-sm tracking-[0.12em] sm:tracking-[0.2em] uppercase bg-gray-50 px-2.5 sm:px-3 py-1 rounded-full border border-gray-100 whitespace-nowrap">
          topmarkahWomen
        </span>
      </div>
    </header>
  )
}
