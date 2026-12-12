import { useEffect, useRef } from 'react'
import Avatar from './Avatar'

const label = { calling: 'Calling...', incoming: 'Incoming call', connecting: 'Connecting...', connected: 'Connected' }

export default function CallOverlay({ call, streams, name, onAccept, onEnd }) {
  const remote = useRef(null)
  const local = useRef(null)

  useEffect(() => { if (remote.current) remote.current.srcObject = streams.remote }, [streams.remote, call])
  useEffect(() => { if (local.current) local.current.srcObject = streams.local }, [streams.local, call])

  if (!call) return null
  const showVideo = call.video && streams.remote
  return (
    <div className="fixed inset-0 z-30 flex flex-col items-center justify-between bg-[#0b141a] p-6 text-white">
      <div className="text-center">
        <p className="text-xl font-semibold">{name}</p>
        <p className="text-sm text-[#cfefe6]">{call.video ? 'Video call' : 'Voice call'} - {label[call.status]}</p>
      </div>
      <div className="relative flex w-full max-w-2xl flex-1 items-center justify-center">
        {/* the remote element also plays voice-call audio */}
        <video ref={remote} autoPlay playsInline className={showVideo ? 'max-h-full w-full rounded-2xl bg-black' : 'hidden'} />
        {!showVideo && <div className="scale-[2.5]"><Avatar name={name} /></div>}
        {call.video && streams.local && (
          <video ref={local} autoPlay playsInline muted className="absolute bottom-2 right-2 h-32 w-24 rounded-xl bg-black object-cover" />
        )}
      </div>
      <div className="flex gap-6">
        {call.status === 'incoming' && (
          <button onClick={onAccept} className="rounded-full bg-[#25d366] px-8 py-3 font-semibold text-black">Accept</button>
        )}
        <button onClick={onEnd} className="rounded-full bg-red-600 px-8 py-3 font-semibold">
          {call.status === 'incoming' ? 'Decline' : 'End'}
        </button>
      </div>
    </div>
  )
}
