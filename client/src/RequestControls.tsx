import type {ComponentProps} from 'react'
import styles from './RequestControls.module.css'

type Props = ComponentProps<'button'> & {busy: boolean, label: string, progress: string}

export function RequestButton({busy, label, progress, className, disabled, ...props}: Props) {
  const visible = busy ? progress : label
  return <button {...props} disabled={busy || disabled} className={styles.action + ' ' + (className ?? '')}
    aria-label={visible} data-pending={busy} data-reserve={busy ? label : progress}>
    <span role="status">{visible}</span>
  </button>
}

export function RequestError({message, reserve}: {message: string | undefined, reserve: string}) {
  return <div className={styles.error} data-reserve={reserve}>
    {message && <span role="alert">{message}</span>}
  </div>
}
