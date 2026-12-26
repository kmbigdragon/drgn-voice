// The few building blocks all screens share.

import type { ComponentType, ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native'
import { serverUrl } from '@drgn/core/api/endpoint'
import { useColors } from './colors'
import { T } from './strings'

type LabelProps = {
  children: ReactNode
  dim?: boolean
  bold?: boolean
  center?: boolean
  size?: number
  color?: string
  lines?: number
}

export function Label({ children, dim, bold, center, size = 15, color, lines }: LabelProps) {
  const c = useColors()
  return (
    <Text
      numberOfLines={lines}
      style={{
        color: color ?? (dim ? c.dim : c.text),
        fontSize: size,
        fontWeight: bold ? '600' : '400',
        textAlign: center ? 'center' : undefined,
      }}
    >
      {children}
    </Text>
  )
}

type ButtonProps = { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; kind?: 'primary' | 'plain' }

export function Button({ label, onPress, busy, disabled, kind = 'primary' }: ButtonProps) {
  const c = useColors()
  const primary = kind === 'primary'
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? { backgroundColor: c.accent } : { borderColor: c.line, borderWidth: 1, backgroundColor: c.surface },
        { opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={primary ? c.onAccent : c.text} />
      ) : (
        <Text style={[styles.buttonText, { color: primary ? c.onAccent : c.text }]}>{label}</Text>
      )}
    </Pressable>
  )
}

export function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useColors()
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={{ paddingVertical: 6 }}>
      <Text style={{ color: c.accent, fontSize: 15, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  )
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const c = useColors()
  return (
    <View style={{ gap: 6 }}>
      <Label size={14}>{label}</Label>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.dim}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        style={[styles.input, { color: c.text, borderColor: c.line, backgroundColor: c.surface }]}
      />
      {hint && (
        <Label dim size={13}>
          {hint}
        </Label>
      )}
    </View>
  )
}

export function ErrorText({ children }: { children: string }) {
  const c = useColors()
  return children ? (
    <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontSize: 14 }}>
      {children}
    </Text>
  ) : null
}

/** A dialog at the bottom of the screen. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const c = useColors()
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable accessibilityLabel={T.cancel} style={{ flex: 1, backgroundColor: '#00000080' }} onPress={onClose} />
        <View style={{ gap: 16, padding: 20, paddingBottom: 32, backgroundColor: c.background }}>
          <Label bold size={20}>
            {title}
          </Label>
          {children}
          <Button kind="plain" label={T.cancel} onPress={onClose} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export type Icon = ComponentType<{ size?: number | string; color?: string; strokeWidth?: number | string }>

type IconButtonProps = {
  icon: Icon
  label: string
  onPress: () => void
  /** Off, e.g. a muted microphone. */
  off?: boolean
  active?: boolean
  danger?: boolean
}

export function IconButton({ icon: Glyph, label, onPress, off, active, danger }: IconButtonProps) {
  const c = useColors()
  const background = danger ? c.danger : active ? c.accentSoft : c.tile
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { backgroundColor: background, opacity: pressed ? 0.7 : 1 }]}
    >
      <Glyph size={24} strokeWidth={1.75} color={danger ? '#ffffff' : off ? c.danger : c.text} />
    </Pressable>
  )
}

export function Avatar({ name, url, size = 56 }: { name: string; url: string; size?: number }) {
  const c = useColors()
  const round = { width: size, height: size, borderRadius: size / 2 }
  if (url) return <Image source={{ uri: serverUrl(url) }} style={round} accessibilityIgnoresInvertColors />
  return (
    <View style={[round, { backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ color: c.accent, fontSize: size * 0.36, fontWeight: '600' }}>{[...name].slice(0, 2).join('').toUpperCase()}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  iconButton: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
})
