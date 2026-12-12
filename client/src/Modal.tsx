import {useLayoutEffect, useRef, type ComponentProps} from 'react'

export function Modal({busy, close, ...props}: ComponentProps<'dialog'> & {busy: boolean, close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const popup = dialog.current!
    popup.showModal()
    return () => popup.close()
  }, [])
  return <dialog {...props} ref={dialog} onCancel={event => busy ? event.preventDefault() : close()} />
}
