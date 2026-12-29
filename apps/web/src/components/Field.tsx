import { Stack, Text } from '@mantine/core'
import type { ReactNode } from 'react'

/** A control that has no label of its own, with one and an explanation. */
export function Field({ label, description, children }: { label: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        {label}
      </Text>
      {children}
      {description && (
        <Text size="xs" c="dimmed">
          {description}
        </Text>
      )}
    </Stack>
  )
}
