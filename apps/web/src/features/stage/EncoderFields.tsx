// How screens are encoded, and by what. Shown when starting a share and in the settings.

import { Button, SegmentedControl } from '@mantine/core'
import { useEffect, useState } from 'react'
import { desktop, type GpuMode, type GpuState } from '@drgn/core/desktop'
import { encoderOf, type CodecChoice, type Encoder } from '@drgn/core/media/codecs'
import { Field } from '../../components/Field'
import { useT } from '../../i18n'
import { useSettings } from '../../stores/settings'
import { useVoice } from '../../stores/voice'

export function CodecField() {
  const codec = useSettings((s) => s.codec)
  const update = useSettings((s) => s.update)
  const { resolution, fps } = useSettings((s) => s.screen)
  const encrypted = useVoice((s) => !!s.roomKey)
  const [encoders, setEncoders] = useState<{ h264?: Encoder; av1?: Encoder }>({})
  const T = useT().encoder

  useEffect(() => {
    let current = true
    const width = Math.round((resolution * 16) / 9)
    void Promise.all([encoderOf('h264', width, resolution, fps), encoderOf('av1', width, resolution, fps)]).then(([h264, av1]) => {
      if (current) setEncoders({ h264, av1 })
    })
    return () => {
      current = false
    }
  }, [resolution, fps])

  const label = (name: string, encoder?: Encoder) => (encoder ? `${name} (${encoder.toUpperCase()})` : name)
  const hint = encrypted
    ? T.encrypted
    : codec === 'av1' && encoders.av1 === 'cpu'
      ? T.av1Slow
      : { auto: T.autoHint, h264: T.h264Hint, av1: T.av1Hint }[codec]

  return (
    <Field label={T.codec} description={hint}>
      <SegmentedControl
        fullWidth
        value={codec}
        onChange={(v) => update({ codec: v as CodecChoice })}
        data={[
          { label: T.auto, value: 'auto' },
          { label: label('H.264', encoders.h264), value: 'h264' },
          { label: label('AV1', encoders.av1), value: 'av1', disabled: encoders.av1 === null },
        ]}
      />
    </Field>
  )
}

export function GpuField() {
  const gpu = desktop()?.gpu
  const inRoom = useVoice((s) => s.phase !== 'idle')
  const [state, setState] = useState<GpuState | null>(null)
  const T = useT().encoder

  useEffect(() => {
    void gpu?.state().then(setState)
  }, [gpu])

  if (!gpu) return <Field label={T.gpu} description={desktop() ? T.gpuOldApp : T.gpuBrowser} />
  if (!state) return null
  const by = (used: boolean) => (used ? 'GPU' : 'CPU')
  const { rendering, encoding, decoding } = state.uses
  return (
    <Field label={T.gpu} description={T.gpuUses(by(rendering), by(encoding), by(decoding))}>
      <SegmentedControl
        fullWidth
        value={state.chosen}
        onChange={(v) => void gpu.choose(v as GpuMode).then(setState)}
        data={[
          { label: T.auto, value: 'auto' },
          { label: 'GPU', value: 'gpu' },
          { label: 'CPU', value: 'cpu' },
        ]}
      />
      {state.chosen !== state.running && (
        <div className="flex items-center justify-between gap-3 py-1 text-[13px]">
          <span>{inRoom ? T.restartLeaves : T.restartNeeded}</span>
          <Button size="xs" variant="default" className="shrink-0" onClick={() => gpu.restart()}>
            {T.restart}
          </Button>
        </div>
      )}
    </Field>
  )
}
