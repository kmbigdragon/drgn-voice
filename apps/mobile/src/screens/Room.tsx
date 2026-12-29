import IconCameraRotate from '@tabler/icons-react-native/IconCameraRotate'
import IconEar from '@tabler/icons-react-native/IconEar'
import IconHeadphones from '@tabler/icons-react-native/IconHeadphones'
import IconHeadphonesOff from '@tabler/icons-react-native/IconHeadphonesOff'
import IconMicrophone from '@tabler/icons-react-native/IconMicrophone'
import IconMicrophoneOff from '@tabler/icons-react-native/IconMicrophoneOff'
import IconPhoneOff from '@tabler/icons-react-native/IconPhoneOff'
import IconUserPlus from '@tabler/icons-react-native/IconUserPlus'
import IconVideo from '@tabler/icons-react-native/IconVideo'
import IconVideoOff from '@tabler/icons-react-native/IconVideoOff'
import IconVolume from '@tabler/icons-react-native/IconVolume'
import { useKeepAwake } from 'expo-keep-awake'
import { useEffect, useState } from 'react'
import { BackHandler, FlatList, Pressable, Share, StyleSheet, useWindowDimensions, View } from 'react-native'
import { MediaStream, RTCView, type MediaStreamTrack } from 'react-native-webrtc'
import { countUp } from '@drgn/core/clock'
import type { Member, Room } from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { useColors } from '../colors'
import { roomLink, useInvite } from '../invite'
import { T } from '../strings'
import { Avatar, IconButton, Label } from '../ui'
import {
  flipCamera,
  leaveRoom,
  reportActivity,
  toggleCamera,
  toggleDeafen,
  toggleLoudspeaker,
  toggleMute,
  trackOf,
  useCurrentRoom,
  useSelfId,
  useVoice,
  watch,
} from '../voice'

type VideoProps = { track: MediaStreamTrack; fit: 'contain' | 'cover'; mirror?: boolean }

/** Give it the track's id as key: it shows the track it started with. */
function Video({ track, fit, mirror }: VideoProps) {
  // The view takes streams only. This one goes with it, the track stays.
  const [stream] = useState(() => new MediaStream([track]))
  useEffect(() => () => stream.release(false), [stream])
  return <RTCView style={StyleSheet.absoluteFill} streamURL={stream.toURL()} objectFit={fit} mirror={mirror} />
}

function Tile({ member, width }: { member: Member; width: number }) {
  const c = useColors()
  const self = useSelfId() === member.userId
  const speaking = useVoice((s) => s.speaking[member.userId] ?? false)
  const ping = useVoice((s) => s.pings[member.userId])
  const watched = useVoice((s) => s.watching === member.userId)
  const mirrored = useVoice((s) => s.frontCamera) && self
  const camera = useVoice((s) => (self ? s.camera?.getVideoTracks()[0] : trackOf(s.remote[member.userId]?.camera)))
  return (
    <View
      style={{
        width,
        height: width * 0.8,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: speaking ? c.accent : 'transparent',
        backgroundColor: c.tile,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {member.camera && camera ? (
        <Video key={camera.id} track={camera} fit="cover" mirror={mirrored} />
      ) : (
        <Avatar name={member.username} url={member.avatarUrl} size={64} />
      )}
      {member.screen && !self && (
        <Pressable
          accessibilityRole="button"
          onPress={() => watch(watched ? null : member.userId)}
          style={{ position: 'absolute', top: 8, right: 8, borderRadius: 8, padding: 8, backgroundColor: c.danger }}
        >
          <Label color="#ffffff" bold size={13}>
            {T.live} · {watched ? T.stopWatching : T.watch}
          </Label>
        </Pressable>
      )}
      <View style={[styles.name, { backgroundColor: c.surface }]}>
        {(member.muted || member.serverMuted) && <IconMicrophoneOff size={15} color={c.danger} />}
        {member.deafened && <IconHeadphonesOff size={15} color={c.danger} />}
        <View style={{ flexShrink: 1 }}>
          <Label size={13} lines={1}>
            {self ? `${member.username} (${T.you})` : member.username}
          </Label>
        </View>
        {ping ? (
          <Label dim size={12}>
            {`${ping} ms`}
          </Label>
        ) : null}
      </View>
    </View>
  )
}

/** The watched screen share. Keeps the display on. */
function Stage({ userId }: { userId: string }) {
  useKeepAwake()
  const screen = useVoice((s) => trackOf(s.remote[userId]?.screen))
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      watch(null)
      return true
    })
    return () => subscription.remove()
  }, [])
  return <View style={{ flex: 2, backgroundColor: '#000000' }}>{screen && <Video key={screen.id} track={screen} fit="contain" />}</View>
}

/** How long a room has been open, counting up. */
function useAge(room: Room | undefined): string {
  const ahead = useSession((s) => s.serverAheadMs)
  const [age, setAge] = useState('')
  const since = Number(room?.createdAtMs ?? 0) - ahead
  useEffect(() => countUp(since, setAge), [since])
  return age
}

export function RoomScreen() {
  const c = useColors()
  const room = useCurrentRoom()
  const age = useAge(room)
  const { width, height } = useWindowDimensions()
  const { phase, muted, deafened, camera, loudspeaker, watching } = useVoice()
  if (!room) return null

  // Turned sideways, a share gets the whole height.
  const wide = width > height
  const columns = watching && wide ? 1 : Math.max(2, Math.floor(width / 260))
  const listWidth = watching && wide ? 220 : width
  const tile = (listWidth - 16 * 2 - 12 * (columns - 1)) / columns

  const invite = () => void Share.share({ message: roomLink(room.code) }).catch(() => {})
  const leave = () => {
    // The link that led here is answered.
    useInvite.setState({ code: null })
    leaveRoom()
  }

  return (
    <View style={{ flex: 1 }} onTouchStart={reportActivity}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
        <View style={{ flex: 1 }}>
          <Label bold size={19} lines={1}>
            {room.name}
          </Label>
          <Label dim size={13}>
            {phase === 'connected'
              ? `${T.people(room.members.length, room.maxMembers)} · ${age}`
              : phase === 'reconnecting'
                ? T.reconnecting
                : T.connecting}
          </Label>
        </View>
        <IconButton icon={IconUserPlus} label={T.invite} onPress={invite} />
      </View>

      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
        {watching && <Stage userId={watching} />}
        <FlatList
          key={columns}
          data={room.members}
          keyExtractor={(member) => member.userId}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? { gap: 12 } : undefined}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          style={watching && wide ? { flexGrow: 0, width: listWidth } : { flex: 1 }}
          renderItem={({ item }) => <Tile member={item} width={tile} />}
        />
      </View>

      <View
        style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, padding: 12, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface }}
      >
        <IconButton
          icon={muted || deafened ? IconMicrophoneOff : IconMicrophone}
          label={muted || deafened ? T.unmute : T.mute}
          off={muted || deafened}
          onPress={toggleMute}
        />
        <IconButton
          icon={deafened ? IconHeadphonesOff : IconHeadphones}
          label={deafened ? T.undeafen : T.deafen}
          off={deafened}
          onPress={toggleDeafen}
        />
        <IconButton
          icon={camera ? IconVideo : IconVideoOff}
          label={camera ? T.cameraOff : T.cameraOn}
          active={!!camera}
          onPress={() => void toggleCamera()}
        />
        {camera ? (
          <IconButton icon={IconCameraRotate} label={T.flip} onPress={flipCamera} />
        ) : (
          <IconButton icon={loudspeaker ? IconVolume : IconEar} label={T.speaker} active={loudspeaker} onPress={toggleLoudspeaker} />
        )}
        <IconButton icon={IconPhoneOff} label={T.leave} danger onPress={leave} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  name: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    maxWidth: '88%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
})
