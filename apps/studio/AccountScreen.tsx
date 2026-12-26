import type { ComponentProps, ReactNode } from 'react'
import { Form } from '../../packages/ui'
import { Brand } from './Brand'

/** The centered card shown before the workspace opens: signing in, joining and problems. */
export function AccountScreen({
  title,
  children,
  onSubmit,
}: {
  title?: string
  children: ReactNode
  /** Makes the card a form. */
  onSubmit?: ComponentProps<typeof Form>['onSubmit']
}) {
  const content = (
    <>
      <Brand />
      {title && <h1>{title}</h1>}
      {children}
    </>
  )
  return (
    <main className="accountScreen">
      {onSubmit ? (
        <Form className="login stack" onSubmit={onSubmit}>
          {content}
        </Form>
      ) : (
        <div className="login stack">{content}</div>
      )}
    </main>
  )
}
