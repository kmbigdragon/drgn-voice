// What can be done about another member: their volume for me, and for the
// room owner muting them for everyone, handing the room over and removing them.

import { Button, Slider } from '@mantine/core'
import { IconCrown, IconMicrophone, IconMicrophoneOff, IconUserMinus } from '@tabler/icons-react'
import { useState } from 'react'
import { ModerateAction, type Member } from '@drgn/core/proto/voice_pb'
import { UserAvatar } from '../../components/UserAvatar'
import { useT } from '../../i18n'
import { MAX_VOLUME } from '../../media/player'
import { useSettings } from '../../stores/settings'
import { moderate, useCurrentRoom, useSelfId } from '../../stores/voice'

function VolumeSlider({ label, volume, onChange }: { label: string; volume: number; onChange: (volume: number) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold tracking-wider text-dim uppercase">{label}</span>
        <span className="font-medium tabular-nums">{Math.round(volume * 100)}%</span>
      </div>
      <Slider
        value={Math.round(volume * 100)}
        onChange={(v) => onChange(v / 100)}
        label={null}
        min={0}
        max={MAX_VOLUME * 100}
        marks={[{ value: 100 }]}
        size="sm"
        thumbLabel={label}
      />
    </div>
  )
}

function OwnerActions({ member }: { member: Member }) {
  const [confirming, setConfirming] = useState<ModerateAction | null>(null)
  const T = useT()
  const act = (action: ModerateAction) => {
    setConfirming(null)
    void moderate(member.userId, action)
  }
  if (confirming !== null) {
    const removing = confirming === ModerateAction.REMOVE
    return (
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <p className="text-sm">
          {removing ? T.rooms.removeConfirm(member.username) : T.rooms.makeOwnerConfirm(member.username)}
        </p>
        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" onClick={() => setConfirming(null)}>
            {T.common.cancel}
          </Button>
          <Button size="xs" color={removing ? 'red' : undefined} onClick={() => act(confirming)}>
            {removing ? T.rooms.removeMember : T.rooms.makeOwner}
          </Button>
        </div>
      </div>
    )
  }
  const button = { size: 'xs', variant: 'subtle', color: 'gray', justify: 'flex-start', fullWidth: true } as const
  return (
    <div className="-mx-1 flex flex-col border-t border-line pt-2">
      <Button
        {...button}
        leftSection={member.serverMuted ? <IconMicrophone size={16} stroke={1.75} /> : <IconMicrophoneOff size={16} stroke={1.75} />}
        onClick={() => act(member.serverMuted ? ModerateAction.UNMUTE : ModerateAction.MUTE)}
      >
        {member.serverMuted ? T.rooms.unmuteForAll : T.rooms.muteForAll}
      </Button>
      <Button {...button} leftSection={<IconCrown size={16} stroke={1.75} />} onClick={() => setConfirming(ModerateAction.MAKE_OWNER)}>
        {T.rooms.makeOwner}
      </Button>
      <Button
        {...button}
        color="red"
        leftSection={<IconUserMinus size={16} stroke={1.75} />}
        onClick={() => setConfirming(ModerateAction.REMOVE)}
      >
        {T.rooms.removeMember}
      </Button>
    </div>
  )
}

export function MemberControls({ member }: { member: Member }) {
  const volume = useSettings((s) => s.volumes[member.userId] ?? 1)
  const streamVolume = useSettings((s) => s.streamVolumes[member.userId] ?? 1)
  const setVolume = useSettings((s) => s.setVolume)
  const setStreamVolume = useSettings((s) => s.setStreamVolume)
  const owner = useCurrentRoom()?.ownerId === useSelfId()
  const T = useT()
  return (
    <div className="flex w-60 flex-col gap-3">
      <div className="flex items-center gap-2">
        <UserAvatar name={member.username} url={member.avatarUrl} size={28} />
        <span className="min-w-0 truncate font-semibold">{member.username}</span>
      </div>
      <VolumeSlider label={T.rooms.volume} volume={volume} onChange={(v) => setVolume(member.userId, v)} />
      {member.screen && (
        <VolumeSlider label={T.rooms.streamVolume} volume={streamVolume} onChange={(v) => setStreamVolume(member.userId, v)} />
      )}
      {owner && <OwnerActions member={member} />}
    </div>
  )
}
