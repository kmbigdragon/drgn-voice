import { Avatar, type AvatarProps } from '@mantine/core'
import { serverUrl } from '@drgn/core/api/endpoint'

type Props = Omit<AvatarProps, 'src' | 'name' | 'color'> & { name?: string; url?: string }

/**
 * A person's picture, or their initials when they have none or it fails to
 * load (a link can break at any time).
 */
export function UserAvatar({ name, url, ...props }: Props) {
  return (
    <Avatar
      name={name}
      color="initials"
      src={url ? serverUrl(url) : null}
      imageProps={{ referrerPolicy: 'no-referrer', draggable: false }}
      {...props}
    />
  )
}
