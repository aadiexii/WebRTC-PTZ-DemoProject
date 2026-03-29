import { useEffect, useEffectEvent, useRef, useState } from 'react'
import PTZControls from './components/PTZControls'
import { usePTZ } from './hooks/usePTZ'
import './App.css'

const SIGNALING_SERVER_URL =
  import.meta.env.VITE_SIGNALING_URL ?? 'ws://localhost:8080'

const iceConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
}

function App() {
  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)
  const pcRef = useRef(null)
  const wsRef = useRef(null)
  const localStreamRef = useRef(null)
  const videoTrackRef = useRef(null)
  const pendingIceCandidatesRef = useRef([])

  const [status, setStatus] = useState('Connecting to signaling server...')
  const [isSignalReady, setIsSignalReady] = useState(false)
  const [isStartingCall, setIsStartingCall] = useState(false)
  const [isCallActive, setIsCallActive] = useState(false)

  const { ptzSupport, ptzRanges, currentPTZ, detectPTZ, applyPTZ, resetPTZ } =
    usePTZ()

  function attachStream(videoRef, stream) {
    if (videoRef.current) {
      videoRef.current.srcObject = stream
    }
  }

  function clearVideo(videoRef) {
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }

  function sendSignalMessage(payload) {
    const ws = wsRef.current

    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setStatus('Signaling server is not connected yet.')
      return false
    }

    ws.send(JSON.stringify(payload))
    return true
  }

  function cleanupPeerConnection() {
    const pc = pcRef.current

    if (pc) {
      pc.onicecandidate = null
      pc.ontrack = null
      pc.oniceconnectionstatechange = null
      pc.close()
      pcRef.current = null
    }

    pendingIceCandidatesRef.current = []
    clearVideo(remoteVideoRef)
    setIsCallActive(false)
    setIsStartingCall(false)
  }

  function cleanupLocalStream() {
    const stream = localStreamRef.current

    if (stream) {
      stream.getTracks().forEach((track) => track.stop())
      localStreamRef.current = null
    }

    videoTrackRef.current = null
    resetPTZ()
    clearVideo(localVideoRef)
  }

  async function ensureLocalStream() {
    if (localStreamRef.current) {
      videoTrackRef.current =
        localStreamRef.current.getVideoTracks()[0] ?? videoTrackRef.current
      detectPTZ(videoTrackRef.current)
      attachStream(localVideoRef, localStreamRef.current)
      return localStreamRef.current
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        pan: true,
        tilt: true,
        zoom: true,
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: true,
    })

    localStreamRef.current = stream
    videoTrackRef.current = stream.getVideoTracks()[0] ?? null
    detectPTZ(videoTrackRef.current)
    attachStream(localVideoRef, stream)
    return stream
  }

  async function flushPendingIceCandidates(pc) {
    if (!pc.remoteDescription) {
      return
    }

    const queuedCandidates = [...pendingIceCandidatesRef.current]
    pendingIceCandidatesRef.current = []

    for (const candidate of queuedCandidates) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate))
    }
  }

  function createPeerConnection(stream) {
    if (pcRef.current && pcRef.current.signalingState !== 'closed') {
      return pcRef.current
    }

    const pc = new RTCPeerConnection(iceConfig)
    pcRef.current = pc

    stream.getTracks().forEach((track) => {
      pc.addTrack(track, stream)
    })

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        sendSignalMessage({
          type: 'ice-candidate',
          candidate,
        })
      }
    }

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams

      if (remoteStream) {
        attachStream(remoteVideoRef, remoteStream)
        setIsCallActive(true)
        setStatus('Connected. Remote stream received.')
      }
    }

    pc.oniceconnectionstatechange = () => {
      const { iceConnectionState } = pc

      if (iceConnectionState === 'checking') {
        setStatus('Negotiating peer connection...')
      }

      if (
        iceConnectionState === 'connected' ||
        iceConnectionState === 'completed'
      ) {
        setIsCallActive(true)
        setIsStartingCall(false)
        setStatus('Peer-to-peer connection established.')
      }

      if (iceConnectionState === 'disconnected') {
        setIsCallActive(false)
        setStatus('Peer connection interrupted. Waiting to reconnect...')
      }

      if (iceConnectionState === 'failed') {
        setIsCallActive(false)
        setIsStartingCall(false)
        setStatus('Connection failed. Refresh both tabs and try again.')
      }

      if (iceConnectionState === 'closed') {
        setIsCallActive(false)
        setIsStartingCall(false)
      }
    }

    return pc
  }

  async function handleIncomingOffer(sdp) {
    try {
      setIsStartingCall(true)
      setStatus('Incoming call detected. Preparing answer...')

      if (pcRef.current && pcRef.current.signalingState !== 'closed') {
        cleanupPeerConnection()
      }

      const stream = await ensureLocalStream()
      const pc = createPeerConnection(stream)

      await pc.setRemoteDescription(new RTCSessionDescription(sdp))
      await flushPendingIceCandidates(pc)

      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)

      const sent = sendSignalMessage({ type: 'answer', sdp: answer })

      if (sent) {
        setStatus('Answer sent. Finalizing connection...')
      } else {
        setIsStartingCall(false)
      }
    } catch (error) {
      console.error('Failed to handle incoming offer:', error)
      setIsStartingCall(false)
      setStatus('Could not answer the incoming call. Check permissions.')
    }
  }

  async function handleIncomingAnswer(sdp) {
    try {
      const pc = pcRef.current

      if (!pc) {
        setStatus('Received an answer before creating an offer.')
        setIsStartingCall(false)
        return
      }

      await pc.setRemoteDescription(new RTCSessionDescription(sdp))
      await flushPendingIceCandidates(pc)

      setStatus('Answer received. Establishing direct connection...')
    } catch (error) {
      console.error('Failed to handle incoming answer:', error)
      setIsStartingCall(false)
      setStatus('Could not apply the answer from the other peer.')
    }
  }

  async function handleIncomingIceCandidate(candidate) {
    const pc = pcRef.current

    if (!pc || !pc.remoteDescription) {
      pendingIceCandidatesRef.current.push(candidate)
      return
    }

    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate))
    } catch (error) {
      console.warn('Error adding ICE candidate:', error)
    }
  }

  const handleSignalingMessage = useEffectEvent(async (event) => {
    try {
      const data = JSON.parse(event.data)

      switch (data.type) {
        case 'offer':
          await handleIncomingOffer(data.sdp)
          break
        case 'answer':
          await handleIncomingAnswer(data.sdp)
          break
        case 'ice-candidate':
          await handleIncomingIceCandidate(data.candidate)
          break
        default:
          console.warn('Unhandled signaling message type:', data.type)
      }
    } catch (error) {
      console.error('Failed to process signaling message:', error)
      setStatus('Received an invalid signaling message.')
    }
  })

  const releaseResources = useEffectEvent(() => {
    cleanupPeerConnection()
    cleanupLocalStream()
  })

  useEffect(() => {
    const ws = new WebSocket(SIGNALING_SERVER_URL)
    wsRef.current = ws

    ws.onopen = () => {
      setIsSignalReady(true)
      setStatus('Connected. Open this page in another tab, then click Start Call.')
    }

    ws.onclose = () => {
      setIsSignalReady(false)
      setStatus('Disconnected from signaling server.')
    }

    ws.onerror = () => {
      setStatus('WebSocket error. Make sure the backend is running.')
    }

    ws.onmessage = (event) => {
      void handleSignalingMessage(event)
    }

    return () => {
      ws.onopen = null
      ws.onclose = null
      ws.onerror = null
      ws.onmessage = null

      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close()
      }

      releaseResources()
    }
  }, [])

  async function startCall() {
    if (isStartingCall || isCallActive) {
      return
    }

    try {
      setIsStartingCall(true)
      setStatus('Requesting camera and microphone access...')

      const stream = await ensureLocalStream()

      if (pcRef.current && pcRef.current.signalingState !== 'closed') {
        cleanupPeerConnection()
      }

      const pc = createPeerConnection(stream)
      const offer = await pc.createOffer()

      await pc.setLocalDescription(offer)

      const sent = sendSignalMessage({
        type: 'offer',
        sdp: offer,
      })

      if (sent) {
        setStatus('Offer sent. Waiting for the other tab to answer...')
      } else {
        setIsStartingCall(false)
      }
    } catch (error) {
      console.error('Failed to start the call:', error)
      setIsStartingCall(false)
      setStatus('Could not start the call. Check camera permissions.')
    }
  }

  function handleZoomChange(value) {
    void applyPTZ(videoTrackRef.current, { zoom: value })
  }

  function handlePanChange(value) {
    void applyPTZ(videoTrackRef.current, { pan: value })
  }

  function handleTiltChange(value) {
    void applyPTZ(videoTrackRef.current, { tilt: value })
  }

  const hasLocalStream = Boolean(localStreamRef.current)
  const hasAnyPTZSupport = ptzSupport.pan || ptzSupport.tilt || ptzSupport.zoom
  const statusTone = isCallActive
    ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-100'
    : isSignalReady
      ? 'border-sky-400/30 bg-sky-400/10 text-sky-100'
      : 'border-amber-400/30 bg-amber-400/10 text-amber-100'

  return (
    <div className="relative min-h-screen overflow-hidden bg-black text-white xl:h-screen">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.08),_transparent_28%),linear-gradient(180deg,_#050505_0%,_#000000_55%,_#050505_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:72px_72px] opacity-30" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-4 sm:px-6 lg:px-8 xl:h-screen xl:py-5">
        <header className="rounded-[1.75rem] border border-white/10 bg-black/70 p-5 shadow-[0_22px_70px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:p-6">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium uppercase tracking-[0.28em] text-slate-300">
                WebRTC + PTZ
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-4xl">
                Black, clean, proposal-ready video call interface.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-400">
                Compact layout for signaling, live video, and PTZ controls without
                forcing unnecessary page scrolling on larger screens.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 xl:min-w-[420px]">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
                <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
                  Signaling
                </p>
                <p className="mt-1 text-sm font-medium text-slate-100">
                  {isSignalReady ? 'Connected' : 'Waiting'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
                <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
                  Session
                </p>
                <p className="mt-1 text-sm font-medium text-slate-100">
                  {isCallActive ? 'Live call' : 'Idle'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
                <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
                  PTZ
                </p>
                <p className="mt-1 text-sm font-medium text-slate-100">
                  {hasAnyPTZSupport ? 'Detected' : 'Unavailable'}
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="mt-4 grid flex-1 min-h-0 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(330px,360px)]">
          <section className="flex min-h-0 flex-col rounded-[1.75rem] border border-white/10 bg-neutral-950/80 p-4 shadow-[0_22px_70px_rgba(0,0,0,0.5)] backdrop-blur-xl sm:p-5">
            <div className="flex flex-col gap-3 border-b border-white/10 pb-4 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.22em] text-slate-500">
                  Live Session
                </p>
                <h2 className="mt-2 text-xl font-semibold text-white sm:text-2xl">
                  Local and remote streams
                </h2>
              </div>

              <div
                className={`rounded-full border px-4 py-2 text-sm font-medium ${statusTone}`}
              >
                {status}
              </div>
            </div>

            <div className="mt-4 grid flex-1 min-h-0 gap-4 md:grid-cols-2">
              <article className="flex min-h-[240px] flex-col rounded-[1.4rem] border border-white/10 bg-black p-3 xl:min-h-0">
                <div className="mb-3 flex items-center justify-between gap-3 px-1">
                  <div>
                    <p className="text-sm font-semibold text-white">You</p>
                    <p className="text-xs text-slate-500">Local camera and microphone</p>
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] uppercase tracking-[0.18em] text-slate-300">
                    Local
                  </span>
                </div>

                <div className="relative flex-1 overflow-hidden rounded-[1.15rem] border border-white/10 bg-neutral-950">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="h-full w-full object-cover"
                  />
                  {!hasLocalStream && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/75 px-6 text-center text-sm text-slate-400">
                      Your preview appears here after camera access is granted.
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/65 to-transparent px-4 py-3 text-[11px] uppercase tracking-[0.22em] text-slate-400">
                    Local preview
                  </div>
                </div>
              </article>

              <article className="flex min-h-[240px] flex-col rounded-[1.4rem] border border-white/10 bg-black p-3 xl:min-h-0">
                <div className="mb-3 flex items-center justify-between gap-3 px-1">
                  <div>
                    <p className="text-sm font-semibold text-white">Remote Peer</p>
                    <p className="text-xs text-slate-500">Incoming media stream</p>
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] uppercase tracking-[0.18em] text-slate-300">
                    Remote
                  </span>
                </div>

                <div className="relative flex-1 overflow-hidden rounded-[1.15rem] border border-white/10 bg-neutral-950">
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className="h-full w-full object-cover"
                  />
                  {!isCallActive && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/75 px-6 text-center text-sm text-slate-400">
                      Remote video appears here once the second tab answers.
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/65 to-transparent px-4 py-3 text-[11px] uppercase tracking-[0.22em] text-slate-400">
                    Remote stream
                  </div>
                </div>
              </article>
            </div>
          </section>

          <aside className="flex min-h-0 flex-col gap-4">
            <section className="rounded-[1.75rem] border border-white/10 bg-neutral-950/80 p-5 shadow-[0_22px_70px_rgba(0,0,0,0.48)] backdrop-blur-xl">
              <p className="text-xs font-medium uppercase tracking-[0.22em] text-slate-500">
                Controls
              </p>
              <h2 className="mt-2 text-xl font-semibold text-white">
                Start the call
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                Open this page in two tabs, keep the backend running, and start
                the offer flow from one side.
              </p>

              <button
                type="button"
                onClick={startCall}
                disabled={!isSignalReady || isStartingCall || isCallActive}
                className="mt-5 w-full rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-black transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500"
              >
                {isCallActive
                  ? 'Call Active'
                  : isStartingCall
                    ? 'Starting Call...'
                    : 'Start Call'}
              </button>

              <div className="mt-4 grid gap-3">
                <div className="rounded-2xl border border-white/10 bg-black px-4 py-3">
                  <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
                    Current Status
                  </p>
                  <p className="mt-1 text-sm text-slate-200">{status}</p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <div className="rounded-2xl border border-white/10 bg-black px-4 py-3">
                    <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
                      Signaling URL
                    </p>
                    <p className="mt-1 break-all font-mono text-xs text-slate-300">
                      {SIGNALING_SERVER_URL}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-black px-4 py-3">
                    <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
                      Quick Guide
                    </p>
                    <p className="mt-1 text-xs leading-6 text-slate-400">
                      1. Start backend.
                      <br />
                      2. Open two tabs.
                      <br />
                      3. Start call.
                      <br />
                      4. Use PTZ if available.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <PTZControls
              ptzSupport={ptzSupport}
              ptzRanges={ptzRanges}
              currentPTZ={currentPTZ}
              onZoomChange={handleZoomChange}
              onPanChange={handlePanChange}
              onTiltChange={handleTiltChange}
            />
          </aside>
        </main>
      </div>
    </div>
  )
}

export default App
