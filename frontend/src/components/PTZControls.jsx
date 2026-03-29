function formatValue(value) {
  if (!Number.isFinite(value)) {
    return '0'
  }

  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

function clampValue(value, range) {
  if (!range) {
    return value ?? 0
  }

  const baseValue = Number.isFinite(value) ? value : range.min
  return Math.min(range.max, Math.max(range.min, baseValue))
}

function StatusBadge({ label, supported }) {
  return (
    <span
      className={`rounded-full border px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] ${
        supported
          ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-100'
          : 'border-white/10 bg-white/[0.04] text-slate-500'
      }`}
    >
      {label}
    </span>
  )
}

function RangeControl({ label, range, value, onChange }) {
  const sliderValue = clampValue(value, range)

  return (
    <div className="rounded-2xl border border-white/10 bg-black p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-white">{label}</p>
          <p className="text-xs text-slate-500">
            Range {formatValue(range.min)} to {formatValue(range.max)}
          </p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-200">
          {formatValue(sliderValue)}
        </span>
      </div>

      <input
        type="range"
        min={range.min}
        max={range.max}
        step={range.step || 1}
        value={sliderValue}
        onChange={(event) => onChange(Number(event.target.value))}
        className="ptz-slider mt-4 w-full"
      />
    </div>
  )
}

export default function PTZControls({
  ptzSupport,
  ptzRanges,
  currentPTZ,
  onZoomChange,
  onPanChange,
  onTiltChange,
}) {
  const anySupported = ptzSupport.pan || ptzSupport.tilt || ptzSupport.zoom

  return (
    <section className="rounded-[1.75rem] border border-white/10 bg-neutral-950/80 p-5 shadow-[0_22px_70px_rgba(0,0,0,0.48)] backdrop-blur-xl">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.22em] text-slate-500">
              PTZ Controls
            </p>
            <h2 className="mt-2 text-xl font-semibold text-white">
              Camera pan, tilt, and zoom
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Controls appear only when the browser and connected camera expose
              PTZ capabilities.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <StatusBadge label="Zoom" supported={ptzSupport.zoom} />
            <StatusBadge label="Pan" supported={ptzSupport.pan} />
            <StatusBadge label="Tilt" supported={ptzSupport.tilt} />
          </div>
        </div>

        {!anySupported ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-black px-4 py-4 text-sm leading-6 text-slate-400">
            PTZ is not available in this browser or on the connected camera.
            If your device supports PTZ, the sliders will appear here after the
            camera starts.
          </div>
        ) : (
          <div className="space-y-3">
            {ptzSupport.zoom && ptzRanges.zoom && (
              <RangeControl
                label="Zoom"
                range={ptzRanges.zoom}
                value={currentPTZ.zoom}
                onChange={onZoomChange}
              />
            )}

            {ptzSupport.pan && ptzRanges.pan && (
              <RangeControl
                label="Pan"
                range={ptzRanges.pan}
                value={currentPTZ.pan}
                onChange={onPanChange}
              />
            )}

            {ptzSupport.tilt && ptzRanges.tilt && (
              <RangeControl
                label="Tilt"
                range={ptzRanges.tilt}
                value={currentPTZ.tilt}
                onChange={onTiltChange}
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}
