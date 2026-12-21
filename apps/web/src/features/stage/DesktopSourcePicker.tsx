import { Button, Group, Modal, ScrollArea, SegmentedControl, Switch, Text } from '@mantine/core'
import { IconAppWindow, IconDeviceDesktop } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { desktop, type CaptureSource, type SourcePick } from '@drgn/core/desktop'
import { useT } from '../../i18n'

type Request = {
  sources: CaptureSource[]
  audio: boolean
  resolve: (pick: SourcePick) => void
}

/**
 * The desktop app's screen/window chooser, shown when a screen share starts.
 * Browsers bring their own, so this renders nothing there.
 */
export function DesktopSourcePicker() {
  const [request, setRequest] = useState<Request | null>(null)
  const [kind, setKind] = useState<CaptureSource['kind']>('screen')
  const [selected, setSelected] = useState<string | null>(null)
  const [audio, setAudio] = useState(true)
  const M = useT()
  const T = M.screenShare

  useEffect(() => {
    const bridge = desktop()
    if (!bridge) return
    return bridge.onPickSource(
      (sources, audioAvailable) =>
        new Promise<SourcePick>((resolve) => {
          setRequest((previous) => {
            previous?.resolve(null)
            return { sources, audio: audioAvailable, resolve }
          })
          const first = sources.find((s) => s.kind === 'screen') ?? sources[0]
          setKind(first?.kind ?? 'screen')
          setSelected(first?.id ?? null)
          setAudio(true)
        }),
    )
  }, [])

  const finish = (pick: SourcePick) => {
    request?.resolve(pick)
    setRequest(null)
  }
  const share = (id = selected) => {
    if (id) finish({ id, audio: !!request?.audio && audio })
  }

  const sources = request?.sources.filter((s) => s.kind === kind) ?? []
  const screens = request?.sources.filter((s) => s.kind === 'screen').length ?? 0
  const windows = (request?.sources.length ?? 0) - screens

  return (
    <Modal opened={!!request} onClose={() => finish(null)} title={T.pickerTitle} size="xl">
      <SegmentedControl
        fullWidth
        value={kind}
        onChange={(v) => {
          const next = v as CaptureSource['kind']
          setKind(next)
          setSelected(request?.sources.find((s) => s.kind === next)?.id ?? null)
        }}
        data={[
          { value: 'screen', label: T.entireScreen(screens) },
          { value: 'window', label: T.window(windows) },
        ]}
      />
      <ScrollArea.Autosize mah="55vh" mt="md" type="auto" offsetScrollbars>
        {sources.length === 0 ? (
          <Text size="sm" c="dimmed" ta="center" py="xl">
            {kind === 'screen' ? T.noScreens : T.noWindows}
          </Text>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {sources.map((source) => {
              const active = source.id === selected
              return (
                <button
                  key={source.id}
                  type="button"
                  onClick={() => setSelected(source.id)}
                  onDoubleClick={() => share(source.id)}
                  className={`group flex min-w-0 cursor-pointer flex-col gap-2 rounded-lg border p-2 text-left transition-colors ${
                    active
                      ? 'border-teal-600 bg-teal-50 dark:border-teal-500 dark:bg-teal-950/40'
                      : 'border-line bg-raised hover:bg-hover'
                  }`}
                >
                  <div className="flex aspect-video items-center justify-center overflow-hidden rounded-md bg-tile">
                    {source.thumbnail ? (
                      <img src={source.thumbnail} alt="" className="h-full w-full object-contain" draggable={false} />
                    ) : source.kind === 'screen' ? (
                      <IconDeviceDesktop size={28} className="text-dim" />
                    ) : (
                      <IconAppWindow size={28} className="text-dim" />
                    )}
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5">
                    {source.icon && <img src={source.icon} alt="" className="size-4 shrink-0" />}
                    <span className="truncate text-sm text-fg">{source.name}</span>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </ScrollArea.Autosize>
      <Group justify="space-between" mt="md">
        {request?.audio ? (
          <Switch label={T.systemAudio} checked={audio} onChange={(e) => setAudio(e.currentTarget.checked)} />
        ) : (
          <span />
        )}
        <Group gap="sm">
          <Button variant="default" onClick={() => finish(null)}>
            {M.common.cancel}
          </Button>
          <Button onClick={() => share()} disabled={!selected}>
            {T.share}
          </Button>
        </Group>
      </Group>
    </Modal>
  )
}
