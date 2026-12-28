import { Loader } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useT } from '../../i18n'

/** After this long something is wrong, and waiting without a word looks broken. */
const SLOW = 8000

/** Covers a stream until its picture is there, or when no more of it arrives. */
export function StreamLoading({ name, small }: { name: string; small?: boolean }) {
  const [slow, setSlow] = useState(false)
  const T = useT()
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-black/70 p-4 text-center text-white" role="status">
      <Loader size={small ? 'sm' : 'md'} color="teal.4" />
      {!small && (
        <>
          <p className="text-sm font-medium">{T.stage.loading(name)}</p>
          {slow && <p className="max-w-xs text-xs text-white/60">{T.stage.loadingSlow(name)}</p>}
        </>
      )}
    </div>
  )
}
