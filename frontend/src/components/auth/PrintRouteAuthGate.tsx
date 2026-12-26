import type { ReactNode } from 'react'
import { useFirebaseAuth } from '../../auth/FirebaseAuthContext'

export default function PrintRouteAuthGate({ children }: { children: ReactNode }) {
  const firebaseAuth = useFirebaseAuth()
  if (firebaseAuth.status === 'loading') return null
  if (firebaseAuth.status !== 'authenticated') {
    return (
      <div style={{ padding: 24, fontFamily: 'Arial, sans-serif', fontSize: 13, color: '#b91c1c' }}>
        Sign in to AdvocateDesk before preparing this document.
      </div>
    )
  }
  return <>{children}</>
}
