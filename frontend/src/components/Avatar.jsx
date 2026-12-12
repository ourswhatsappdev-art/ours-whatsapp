export default function Avatar({ name }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25d366] font-bold text-white">
      {(name || '?').charAt(0).toUpperCase()}
    </span>
  )
}
