import IconLock from '@tabler/icons-react-native/IconLock'
import IconLogout from '@tabler/icons-react-native/IconLogout'
import IconUsers from '@tabler/icons-react-native/IconUsers'
import { useEffect, useState } from 'react'
import { Alert, FlatList, Pressable, View } from 'react-native'
import type { Room } from '@drgn/core/proto/voice_pb'
import { findRoom, useSession } from '@drgn/core/session'
import { useColors } from '../colors'
import { readCode, useInvite } from '../invite'
import { describe, T } from '../strings'
import { Avatar, Button, ErrorText, Field, IconButton, Label, Sheet } from '../ui'
import { createRoom, joinRoom } from '../voice'

function RoomRow({ room, onPress, busy }: { room: Room; onPress: () => void; busy: boolean }) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({
        padding: 16,
        gap: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
        opacity: pressed || busy ? 0.6 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Label bold size={17} lines={1}>
            {room.name}
          </Label>
        </View>
        {(room.locked || room.keyCheck.length > 0) && <IconLock size={18} color={c.dim} />}
        <IconUsers size={18} color={c.dim} />
        <Label dim>{T.people(room.members.length, room.maxMembers)}</Label>
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {room.members.slice(0, 8).map((member) => (
          <Avatar key={member.userId} name={member.username} url={member.avatarUrl} size={28} />
        ))}
      </View>
    </Pressable>
  )
}

function CreateSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await createRoom(name.trim(), password)
    } catch (e) {
      setError(describe(e))
      setBusy(false)
    }
  }
  return (
    <Sheet title={T.createRoom} onClose={onClose}>
      <Field label={T.roomName} value={name} onChangeText={setName} maxLength={64} autoFocus autoCapitalize="sentences" />
      <Field label={T.roomPassword} value={password} onChangeText={setPassword} secureTextEntry autoComplete="off" />
      <ErrorText>{error}</ErrorText>
      <Button label={T.create} onPress={submit} busy={busy} disabled={!name.trim()} />
    </Sheet>
  )
}

/** Joins one room, asking for its password when it has one. */
function JoinSheet({ room, onClose }: { room: Room; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await joinRoom(room.id, password)
    } catch (e) {
      setError(describe(e))
      setBusy(false)
    }
  }
  return (
    <Sheet title={room.name} onClose={onClose}>
      <Label dim>{T.people(room.members.length, room.maxMembers)}</Label>
      {room.locked && <Field label={T.password} value={password} onChangeText={setPassword} secureTextEntry autoFocus autoComplete="off" />}
      <ErrorText>{error}</ErrorText>
      <Button label={T.join} onPress={submit} busy={busy} disabled={room.locked && !password} />
    </Sheet>
  )
}

function CodeSheet({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const code = readCode(text)
  return (
    <Sheet title={T.joinWithCode} onClose={onClose}>
      <Field label={T.codeOrLink} value={text} onChangeText={setText} autoFocus />
      <Button label={T.join} onPress={() => code && onCode(code)} disabled={!code} />
    </Sheet>
  )
}

export function RoomsScreen() {
  const c = useColors()
  const rooms = useSession((s) => s.rooms)
  const online = useSession((s) => s.status === 'online')
  const account = useSession((s) => s.account)
  const signOut = useSession((s) => s.signOut)
  const invite = useInvite((s) => s.code)
  const [sheet, setSheet] = useState<'create' | 'code' | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [joining, setJoining] = useState<string | null>(null)

  const join = async (room: Room) => {
    if (room.keyCheck.length > 0) return Alert.alert(room.name, T.encrypted)
    if (room.locked) return setAsking(room.id)
    setJoining(room.id)
    try {
      await joinRoom(room.id)
    } catch (e) {
      Alert.alert(room.name, describe(e))
    } finally {
      setJoining(null)
    }
  }

  // A link never joins by itself: this asks first.
  const invited = invite ? rooms.find((r) => r.code === invite) : undefined
  const asked = rooms.find((r) => r.id === asking)
  const closeInvite = () => useInvite.setState({ code: null })

  // Hidden rooms are not in the list until the server is asked for them.
  const [missing, setMissing] = useState<{ code: string; reason: string } | null>(null)
  const known = !!invited
  useEffect(() => {
    if (!invite || !online || known) return
    let current = true
    const giveUp = (reason: string) => current && setMissing({ code: invite, reason })
    findRoom(invite).then(
      (found) => found || giveUp(T.codeNotFound(invite)),
      (error) => giveUp(describe(error)),
    )
    return () => {
      current = false
      setMissing(null)
    }
  }, [invite, online, known])

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
        {account && <Avatar name={account.username} url={account.avatarUrl} size={40} />}
        <View style={{ flex: 1 }}>
          <Label bold size={22}>
            {T.rooms}
          </Label>
          {account && (
            <Label dim size={13} lines={1}>
              {account.username}
            </Label>
          )}
        </View>
        <IconButton icon={IconLogout} label={T.signOut} onPress={() => void signOut()} />
      </View>

      <FlatList
        data={rooms}
        keyExtractor={(room) => room.id}
        contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
        renderItem={({ item }) => <RoomRow room={item} busy={joining === item.id} onPress={() => void join(item)} />}
        ListEmptyComponent={
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
            <Label dim center>
              {online ? T.noRooms : T.offline}
            </Label>
          </View>
        }
      />

      <View style={{ gap: 10, padding: 16, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
        <Button label={T.createRoom} onPress={() => setSheet('create')} disabled={!online} />
        <Button kind="plain" label={T.joinWithCode} onPress={() => setSheet('code')} disabled={!online} />
      </View>

      {sheet === 'create' && <CreateSheet onClose={() => setSheet(null)} />}
      {sheet === 'code' && (
        <CodeSheet
          onClose={() => setSheet(null)}
          onCode={(code) => {
            setSheet(null)
            useInvite.setState({ code })
          }}
        />
      )}
      {asked && <JoinSheet room={asked} onClose={() => setAsking(null)} />}
      {!invited && missing && missing.code === invite && (
        <Sheet title={T.joinWithCode} onClose={closeInvite}>
          <Label>{missing.reason}</Label>
        </Sheet>
      )}
      {invited &&
        (invited.keyCheck.length > 0 ? (
          <Sheet title={invited.name} onClose={closeInvite}>
            <Label>{T.encrypted}</Label>
          </Sheet>
        ) : (
          <JoinSheet key={invited.id} room={invited} onClose={closeInvite} />
        ))}
    </View>
  )
}
