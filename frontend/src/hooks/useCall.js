import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'

// 1-to-1 voice/video calls: WebRTC media, Socket.IO signaling.
export function useCall(socket, meId) {
  const [call, setCall] = useState(null) // { chatId, video, status: calling | incoming | connecting | connected }
  const [streams, setStreams] = useState({ local: null, remote: null })
  const [callError, setCallError] = useState('')
  const pcRef = useRef(null)
  const localRef = useRef(null)
  const offerRef = useRef(null)
  const iceQueue = useRef([])
  const callRef = useRef(null)

  const cleanup = useCallback(() => {
    pcRef.current?.close()
    pcRef.current = null
    localRef.current?.getTracks().forEach((t) => t.stop())
    localRef.current = null
    offerRef.current = null
    iceQueue.current = []
    callRef.current = null
    setCall(null)
    setStreams({ local: null, remote: null })
  }, [])

  const makePc = useCallback(
    async (chatId, video) => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video })
      localRef.current = stream
      const { iceServers } = await api('/ice')
      const pc = new RTCPeerConnection({ iceServers })
      pcRef.current = pc
      stream.getTracks().forEach((t) => pc.addTrack(t, stream))
      pc.onicecandidate = (e) => e.candidate && socket.emit('call:ice', { chatId, candidate: e.candidate })
      pc.ontrack = (e) => setStreams((s) => ({ ...s, remote: e.streams[0] }))
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') setCall((c) => (c ? { ...c, status: 'connected' } : c))
        if (pc.connectionState === 'failed') {
          setCallError('The call connection failed (a TURN server may be needed on this network)')
          cleanup()
        }
      }
      setStreams({ local: stream, remote: null })
      return pc
    },
    [socket, cleanup],
  )

  const flushIce = async (pc) => {
    for (const c of iceQueue.current.splice(0)) await pc.addIceCandidate(c).catch(() => {})
  }

  const start = useCallback(
    async (chatId, video) => {
      if (callRef.current || !socket) return
      setCallError('')
      const c = { chatId, video, status: 'calling' }
      callRef.current = c
      setCall(c)
      try {
        const pc = await makePc(chatId, video)
        await pc.setLocalDescription(await pc.createOffer())
        socket.emit('call:offer', { chatId, video, sdp: pc.localDescription })
      } catch (e) {
        cleanup()
        setCallError(e.name === 'NotAllowedError' ? 'Microphone or camera permission was denied' : 'Could not start the call')
      }
    },
    [socket, makePc, cleanup],
  )

  const accept = useCallback(async () => {
    const c = callRef.current
    const offer = offerRef.current
    if (!c || !offer) return
    try {
      setCall({ ...c, status: 'connecting' })
      const pc = await makePc(c.chatId, c.video)
      await pc.setRemoteDescription(offer)
      await flushIce(pc)
      await pc.setLocalDescription(await pc.createAnswer())
      socket.emit('call:answer', { chatId: c.chatId, sdp: pc.localDescription })
    } catch (e) {
      socket.emit('call:end', { chatId: c.chatId })
      cleanup()
      setCallError(e.name === 'NotAllowedError' ? 'Microphone or camera permission was denied' : 'Could not answer the call')
    }
  }, [socket, makePc, cleanup])

  const end = useCallback(() => {
    const c = callRef.current
    if (c && socket) socket.emit(c.status === 'incoming' ? 'call:reject' : 'call:end', { chatId: c.chatId })
    cleanup()
  }, [socket, cleanup])

  useEffect(() => {
    if (!socket) return
    const onOffer = (d) => {
      if (d.from === meId) return
      if (callRef.current) return socket.emit('call:reject', { chatId: d.chatId, busy: true })
      offerRef.current = d.sdp
      const c = { chatId: d.chatId, video: d.video, status: 'incoming' }
      callRef.current = c
      setCall(c)
    }
    const onAnswer = async (d) => {
      if (d.from === meId || callRef.current?.chatId !== d.chatId || !pcRef.current) return
      await pcRef.current.setRemoteDescription(d.sdp).catch(() => {})
      await flushIce(pcRef.current)
      setCall((c) => (c ? { ...c, status: 'connecting' } : c))
    }
    const onIce = (d) => {
      if (d.from === meId || callRef.current?.chatId !== d.chatId) return
      const pc = pcRef.current
      if (pc?.remoteDescription) pc.addIceCandidate(d.candidate).catch(() => {})
      else iceQueue.current.push(d.candidate)
    }
    const onGone = (d) => {
      if (d.from === meId || callRef.current?.chatId !== d.chatId) return
      if (d.busy) setCallError('User is busy on another call')
      else if (callRef.current?.status === 'calling') setCallError('Call declined')
      cleanup()
    }
    socket.on('call:offer', onOffer)
    socket.on('call:answer', onAnswer)
    socket.on('call:ice', onIce)
    socket.on('call:end', onGone)
    socket.on('call:reject', onGone)
    return () => {
      socket.off('call:offer', onOffer)
      socket.off('call:answer', onAnswer)
      socket.off('call:ice', onIce)
      socket.off('call:end', onGone)
      socket.off('call:reject', onGone)
    }
  }, [socket, meId, cleanup])

  return { call, streams, callError, setCallError, start, accept, end }
}
