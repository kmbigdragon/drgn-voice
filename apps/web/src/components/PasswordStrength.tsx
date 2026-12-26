import { Progress } from '@mantine/core'
import { IconCheck, IconX } from '@tabler/icons-react'
import { passwordRules } from '@drgn/core/api/auth'
import { useT } from '../i18n'

/** Which of the password requirements are met. Nothing while the field is empty. */
export function PasswordStrength({ password }: { password: string }) {
  const T = useT().auth
  if (!password) return null
  const met = passwordRules.filter((rule) => rule.test(password)).length
  return (
    <div>
      <Progress
        color={met === passwordRules.length ? 'teal' : met > 2 ? 'yellow' : 'red'}
        value={(met * 100) / passwordRules.length}
        size={4}
        mb="xs"
      />
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        {passwordRules.map((rule) => {
          const meets = rule.test(password)
          return (
            <span
              key={rule.id}
              className={`flex items-center gap-1.5 text-xs ${meets ? 'text-teal-700 dark:text-teal-400' : 'text-dim'}`}
            >
              {meets ? <IconCheck size={14} stroke={2} /> : <IconX size={14} stroke={2} />}
              {T.rules[rule.id]}
            </span>
          )
        })}
      </div>
    </div>
  )
}
