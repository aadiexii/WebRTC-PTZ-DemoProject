import { useCallback, useState } from 'react'

function createDefaultSupport() {
  return {
    pan: false,
    tilt: false,
    zoom: false,
  }
}

function createDefaultRanges() {
  return {
    pan: null,
    tilt: null,
    zoom: null,
  }
}

function createDefaultCurrentPTZ() {
  return {
    pan: 0,
    tilt: 0,
    zoom: 0,
  }
}

export function usePTZ() {
  const [ptzSupport, setPtzSupport] = useState(createDefaultSupport)
  const [ptzRanges, setPtzRanges] = useState(createDefaultRanges)
  const [currentPTZ, setCurrentPTZ] = useState(createDefaultCurrentPTZ)

  const resetPTZ = useCallback(() => {
    setPtzSupport(createDefaultSupport())
    setPtzRanges(createDefaultRanges())
    setCurrentPTZ(createDefaultCurrentPTZ())
  }, [])

  const getCurrentPTZ = useCallback((videoTrack) => {
    if (!videoTrack) {
      return null
    }

    const settings = videoTrack.getSettings?.() ?? {}

    return {
      pan: settings.pan ?? 0,
      tilt: settings.tilt ?? 0,
      zoom: settings.zoom ?? 0,
    }
  }, [])

  const detectPTZ = useCallback(
    (videoTrack) => {
      if (!videoTrack) {
        resetPTZ()
        return
      }

      const capabilities = videoTrack.getCapabilities?.()

      if (!capabilities) {
        console.log('PTZ: getCapabilities() not supported in this browser')
        resetPTZ()
        return
      }

      const support = {
        pan: 'pan' in capabilities,
        tilt: 'tilt' in capabilities,
        zoom: 'zoom' in capabilities,
      }

      const ranges = {
        pan: capabilities.pan ?? null,
        tilt: capabilities.tilt ?? null,
        zoom: capabilities.zoom ?? null,
      }

      setPtzSupport(support)
      setPtzRanges(ranges)

      const currentValues = getCurrentPTZ(videoTrack)

      if (currentValues) {
        setCurrentPTZ(currentValues)
      }

      console.log('PTZ support:', support)
      console.log('PTZ ranges:', ranges)
    },
    [getCurrentPTZ, resetPTZ],
  )

  const applyPTZ = useCallback(
    async (videoTrack, constraints) => {
      if (!videoTrack) {
        return
      }

      try {
        await videoTrack.applyConstraints({
          advanced: [constraints],
        })

        const applied = getCurrentPTZ(videoTrack)

        if (applied) {
          setCurrentPTZ(applied)
        }

        console.log('PTZ applied:', {
          pan: applied?.pan,
          tilt: applied?.tilt,
          zoom: applied?.zoom,
        })
      } catch (error) {
        if (error.name === 'OverconstrainedError') {
          console.warn('PTZ out of range:', error.constraint)
        } else {
          console.error('PTZ error:', error)
        }
      }
    },
    [getCurrentPTZ],
  )

  return {
    ptzSupport,
    ptzRanges,
    currentPTZ,
    detectPTZ,
    applyPTZ,
    getCurrentPTZ,
    resetPTZ,
  }
}
