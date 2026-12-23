export function BootScreen({ label }: { label: string }) {
  return (
    <div className="boot-screen">
      <div className="boot-mark">
        <svg width="42" height="42" viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect width="48" height="48" rx="12" fill="#38271D" />
          <path d="M13 31.5 33.5 15" stroke="#B99A78" strokeWidth="3" strokeLinecap="round" />
          <circle cx="32" cy="32" r="6.5" stroke="#F6F1E9" strokeWidth="2.6" />
          <path d="M14 14h9l-4.5 7.5H14z" fill="#875B3E" />
        </svg>
      </div>
      <div className="spinner" />
      <p>{label}</p>
    </div>
  );
}
